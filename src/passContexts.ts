import * as path from 'node:path';
import { regions, Segment, visibleSegments, withoutComments } from './shader';
import {literalIncludeSpecifier} from './preprocessorMacros';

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

interface IncludeReferences {
    literal: string[];
    computed: boolean;
}

function includeReferences(source: string): IncludeReferences {
    const logical = withoutComments(source.replace(/\\(?:\r\n|\r|\n)/g, ''));
    const references: IncludeReferences = {literal: [], computed: false};
    for (const match of logical.matchAll(/^[ \t]*#[ \t]*include(?:_with_pragmas)?\b[ \t]*([^\r\n]*)/gm)) {
        const specifier = literalIncludeSpecifier(match[1]);
        if (specifier) references.literal.push(specifier);
        else if (/^[A-Za-z_]/.test(match[1].trimStart())) references.computed = true;
    }
    return references;
}

type ReadSource = (file: string) => Promise<string | undefined>;
type ResolveInclude = (from: string, specifier: string) => Promise<string | undefined>;

export async function findPassContexts(target: string, shaders: readonly string[],
    read: ReadSource, resolve: ResolveInclude, cancelled: () => boolean = () => false,
    programs: (file: string, source: string) => ShaderPassContext[] = shaderPasses,
    computedOwner?: (pass: ShaderPassContext, read: ReadSource, resolve: ResolveInclude) => Promise<boolean>): Promise<ShaderPassContext[]> {
    target = path.normalize(target);
    const sources = new Map<string, string | undefined>();
    const resolved = new Map<string, string | undefined>();
    const fileIncludes = new Map<string, IncludeReferences>();
    const contexts: ShaderPassContext[] = [];

    async function load(file: string) {
        if (!sources.has(file)) sources.set(file, await read(file));
        return sources.get(file);
    }

    async function resolveOnce(file: string, name: string) {
        const key = file + '\0' + name;
        if (!resolved.has(key)) {
            const result = await resolve(file, name);
            resolved.set(key, result === undefined ? undefined : path.normalize(result));
        }
        return resolved.get(key);
    }

    async function reaches(file: string, references: IncludeReferences, visited: Set<string>, evidence: {computed: boolean}): Promise<boolean> {
        evidence.computed ||= references.computed;
        for (const name of references.literal) {
            if (cancelled()) return false;
            const next = await resolveOnce(file, name);
            if (!next) continue;
            if (next === target) return true;
            if (visited.has(next)) continue;
            visited.add(next);
            let child = fileIncludes.get(next);
            if (!child) {
                child = includeReferences(await load(next) ?? '');
                fileIncludes.set(next, child);
            }
            if (await reaches(next, child, visited, evidence)) return true;
        }
        return false;
    }

    for (const file of [...new Set(shaders.map(shader => path.normalize(shader)))].sort()) {
        if (cancelled()) return [];
        const source = await load(file);
        if (source === undefined) continue;
        for (const context of programs(file, source)) {
            if (cancelled()) return [];
            const entries = context.segments.map(segment => includeReferences(
                source.slice(segment.offset, segment.offset + segment.text.length)));
            const evidence = {computed: false};
            const references = {literal: entries.flatMap(entry => entry.literal), computed: entries.some(entry => entry.computed)};
            if (await reaches(file, references, new Set([file]), evidence) ||
                (evidence.computed && computedOwner && !cancelled() && await computedOwner(context, load, resolveOnce))) {
                contexts.push(context);
            }
        }
    }
    return cancelled() ? [] : contexts;
}
