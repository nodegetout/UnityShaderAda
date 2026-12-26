import * as path from 'node:path';
import {hlslNumericShape} from './hlslNumericTypes';
import {withoutComments} from './shader';

export interface HlslSource {
    file: string;
    text: string;
}

const define = /^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)([^\r\n]*)/gm;
const include = /^[ \t]*#[ \t]*include(?:_with_pragmas)?\b([^\r\n]*)/gm;
const kernel = /^[ \t]*#[ \t]*pragma[ \t]+kernel[ \t]+[A-Za-z_]\w*([^\r\n]*)/gm;
const variants = /^[ \t]*#[ \t]*pragma[ \t]+(?:multi_compile|shader_feature)(?:_local)?(?:_(?:vertex|fragment|geometry|hull|domain|raytracing))?[ \t]+([^\r\n]*)/gm;

export function hlslPragmaMacroNames(text: string) {
    const names = new Set<string>();
    for (const match of text.matchAll(variants)) {
        for (const keyword of match[1].trim().split(/\s+/)) if (/^[A-Za-z_]\w*$/.test(keyword)) names.add(keyword);
    }
    for (const match of text.matchAll(kernel)) {
        for (const name of match[1].trim().split(/\s+/)) {
            const symbol = /^([A-Za-z_]\w*)(?:=.*)?$/.exec(name);
            if (symbol) names.add(symbol[1]);
        }
    }
    return names;
}

export async function hlslRefactorContext(sources: readonly HlslSource[], read: (file: string) => Promise<string | undefined>,
    resolve: (from: string, specifier: string) => Promise<string | undefined>, cancelled: () => boolean) {
    const visited = new Set<string>();
    const macros = new Set(['UNITY_VERSION', 'SHADER_TARGET', '__FILE__', '__LINE__']);
    const pending = [...sources];
    const resolvedSources: HlslSource[] = [];
    const aliases = new Map<string, Set<string>>();
    const unsafeAliases = new Set<string>();
    while (pending.length) {
        if (cancelled()) return;
        const source = pending.pop()!;
        resolvedSources.push(source);
        const text = withoutComments(source.text.replace(/\\\r?\n/g, ''));
        for (const [, name, replacement] of text.matchAll(define)) {
            macros.add(name);
            const type = hlslNumericShape(name);
            if (!type) continue;
            const target = /^[ \t]+([A-Za-z_]\w*)[ \t]*$/.exec(replacement)?.[1];
            const shape = target && hlslNumericShape(target);
            if (!target || !shape || shape.kind !== type.kind || shape.rows !== type.rows || shape.columns !== type.columns) {
                unsafeAliases.add(name);
                continue;
            }
            if (!aliases.has(name)) aliases.set(name, new Set());
            aliases.get(name)!.add(target);
        }
        for (const name of hlslPragmaMacroNames(text)) {
            macros.add(name);
            if (hlslNumericShape(name)) unsafeAliases.add(name);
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
    // Each expansion must remain a numeric type. Type spellings stay in the
    // generated cast, so Unity still applies the platform's precision or sign.
    const numericAliases = new Set<string>();
    for (let changed = true; changed;) {
        changed = false;
        for (const [name, targets] of aliases) {
            if (unsafeAliases.has(name) || numericAliases.has(name)) continue;
            if ([...targets].every(target => !macros.has(target) || numericAliases.has(target))) {
                numericAliases.add(name);
                changed = true;
            }
        }
    }
    return {macros, sources: resolvedSources, numericAliases};
}
