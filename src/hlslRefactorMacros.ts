import * as path from 'node:path';
import {withoutComments} from './shader';

export interface HlslSource {
    file: string;
    text: string;
}

const define = /^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)/gm;
const include = /^[ \t]*#[ \t]*include(?:_with_pragmas)?\b([^\r\n]*)/gm;
const kernel = /^[ \t]*#[ \t]*pragma[ \t]+kernel[ \t]+[A-Za-z_]\w*([^\r\n]*)/gm;
const variants = /^[ \t]*#[ \t]*pragma[ \t]+(?:multi_compile|shader_feature)(?:_local)?(?:_(?:vertex|fragment|geometry|hull|domain|raytracing))?[ \t]+([^\r\n]*)/gm;

export async function hlslRefactorContext(sources: readonly HlslSource[], read: (file: string) => Promise<string | undefined>,
    resolve: (from: string, specifier: string) => Promise<string | undefined>, cancelled: () => boolean) {
    const visited = new Set<string>();
    const macros = new Set(['UNITY_VERSION', 'SHADER_TARGET', '__FILE__', '__LINE__']);
    const pending = [...sources];
    const resolvedSources: HlslSource[] = [];
    while (pending.length) {
        if (cancelled()) return;
        const source = pending.pop()!;
        resolvedSources.push(source);
        const text = withoutComments(source.text.replace(/\\\r?\n/g, ''));
        for (const match of text.matchAll(define)) macros.add(match[1]);
        for (const match of text.matchAll(variants)) {
            for (const keyword of match[1].trim().split(/\s+/)) if (/^[A-Za-z_]\w*$/.test(keyword)) macros.add(keyword);
        }
        for (const match of text.matchAll(kernel)) {
            for (const name of match[1].trim().split(/\s+/)) {
                const symbol = /^([A-Za-z_]\w*)(?:=.*)?$/.exec(name);
                if (symbol) macros.add(symbol[1]);
            }
        }
        for (const match of text.matchAll(include)) {
            if (cancelled()) return;
            const literal = /^[ \t]*(?:"([^"\r\n]+)"|<([^>\r\n]+)>)[ \t]*$/.exec(match[1]);
            if (!literal) return;
            const resolved = await resolve(source.file, literal[1] ?? literal[2]);
            if (!resolved) return;
            const file = path.normalize(resolved);
            if (visited.has(file)) continue;
            if (visited.size >= 1024) return;
            visited.add(file);
            const dependency = await read(file);
            if (dependency === undefined) return;
            pending.push({file, text: dependency});
        }
    }
    return {macros, sources: resolvedSources};
}
