import * as path from 'node:path';
import { regions, Segment, visibleSegments } from './shader';

export interface ShaderPassContext {
    id: string;
    file: string;
    offset: number;
    label: string;
    passName?: string;
    kernelName?: string;
    kernelMacros?: ReadonlyMap<string, string>;
    segments: Segment[];
}

export function shaderPasses(file: string, source: string): ShaderPassContext[] {
    const contexts: ShaderPassContext[] = [];
    const occurrences = new Map<string, number>();
    let ordinal = 0;
    let previousOffset = 0;
    let line = 1;
    for (const region of regions(source)) {
        if (!region.program || region.shared) continue;
        ordinal++;
        const ancestors = [];
        for (let parent = region.parent; parent; parent = parent.parent) ancestors.push(parent);
        const shader = ancestors.find(parent => parent.name === 'Shader');
        if (!shader) continue;
        const pass = ancestors.find(parent => parent.name === 'Pass');
        for (const character of source.slice(previousOffset, region.start)) {
            if (character === '\n') line++;
        }
        previousOffset = region.start;
        const key = JSON.stringify([shader.label ?? '', pass?.label ?? '', region.name]);
        const occurrence = (occurrences.get(key) ?? 0) + 1;
        occurrences.set(key, occurrence);
        contexts.push({
            id: file + '#' + encodeURIComponent(key) + ':' + occurrence,
            file,
            offset: region.start,
            passName: pass?.label,
            label: (shader.label || path.basename(file)) + ' · ' + (pass?.label || 'Program ' + ordinal)
                + ' (' + path.basename(file) + ':' + line + ')',
            segments: visibleSegments(source, region.start, true)
        });
    }
    return contexts;
}

function includeNames(source: string): string[] {
    // The segment text has already had comments replaced with spaces.
    return [...source.matchAll(/^[ \t]*#[ \t]*include(?:_with_pragmas)?\b[ \t]*(?:"([^"\r\n]+)"|<([^>\r\n]+)>)/gm)]
        .map(match => match[1] ?? match[2]);
}

export async function findPassContexts(target: string, shaders: readonly string[],
    read: (file: string) => Promise<string | undefined>,
    resolve: (from: string, specifier: string) => Promise<string | undefined>,
    cancelled: () => boolean = () => false,
    programs: (file: string, source: string) => ShaderPassContext[] = shaderPasses): Promise<ShaderPassContext[]> {
    target = path.normalize(target);
    const sources = new Map<string, string | undefined>();
    const resolved = new Map<string, string | undefined>();
    const fileIncludes = new Map<string, string[]>();
    const contexts: ShaderPassContext[] = [];

    async function load(file: string) {
        if (!sources.has(file)) sources.set(file, await read(file));
        return sources.get(file);
    }

    async function reaches(file: string, names: string[], visited: Set<string>): Promise<boolean> {
        for (const name of names) {
            if (cancelled()) return false;
            const key = file + '\0' + name;
            if (!resolved.has(key)) {
                const result = await resolve(file, name);
                resolved.set(key, result === undefined ? undefined : path.normalize(result));
            }
            const next = resolved.get(key);
            if (!next) continue;
            if (next === target) return true;
            if (visited.has(next)) continue;
            visited.add(next);
            if (!fileIncludes.has(next)) {
                const source = await load(next);
                fileIncludes.set(next, source === undefined ? [] : includeNames(visibleSegments(source, 0, false)[0].text));
            }
            if (await reaches(next, fileIncludes.get(next)!, visited)) return true;
        }
        return false;
    }

    for (const file of [...new Set(shaders.map(shader => path.normalize(shader)))].sort()) {
        if (cancelled()) return [];
        const source = await load(file);
        if (source === undefined) continue;
        for (const context of programs(file, source)) {
            if (cancelled()) return [];
            const names = context.segments.flatMap(segment => includeNames(segment.text));
            if (await reaches(file, names, new Set([file]))) contexts.push(context);
        }
    }
    return cancelled() ? [] : contexts;
}
