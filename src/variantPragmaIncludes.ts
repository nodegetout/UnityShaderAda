import {normalize} from 'node:path';
import type {ShaderPassContext} from './passContexts';
import {withoutComments} from './shader';
import {readVariantGroups, type VariantGroup} from './variantGroups';

const maxDepth = 16;
const maxFiles = 128;
const maxResolutions = 512;
const maxSourceLength = 1024 * 1024;
const maxTotalLength = 4 * maxSourceLength;

interface VariantGroupLocation {
    groupId: string;
    file: string;
    offset: number;
    /** Zero-based line when the source begins at file offset zero. */
    line?: number;
}

interface PassVariantGroups {
    groups: VariantGroup[];
    locations: VariantGroupLocation[];
    /** Unconditional pragma directives in discovery order. */
    pragmaSources: string[];
    /** Conditional, unsupported, unresolved, cancelled or bounded work was skipped. */
    incomplete: boolean;
}

export interface VariantPragmaIncludeOptions {
    /** Opt-in for older Unity versions. Return true only for project-owned ordinary headers. */
    legacyOrdinaryInclude?: (resolvedFile: string) => boolean;
}

function countAtOrBefore(offsets: readonly number[], offset: number): number {
    let low = 0;
    let high = offsets.length;
    while (low < high) {
        const middle = (low + high) >>> 1;
        if (offsets[middle] <= offset) low = middle + 1;
        else high = middle;
    }
    return low;
}

function logicalSource(source: string) {
    const spliceOffsets: number[] = [];
    const removed = [0];
    const joined = source.replace(/\\(?:\r\n|\n|\r)/g, (match, offset: number) => {
        const total = removed[removed.length - 1];
        spliceOffsets.push(offset - total);
        removed.push(total + match.length);
        return '';
    });
    const lineStarts = Array.from(source.matchAll(/\r\n|\r|\n/g), match => match.index + match[0].length);
    return {
        text: withoutComments(joined),
        offset: (position: number) => position + removed[countAtOrBefore(spliceOffsets, position)],
        line: (position: number) => countAtOrBefore(lineStarts, position),
    };
}

/** Collect explicit variant groups from the pass and its unconditional pragma-include graph. */
export async function readPassVariantGroups(
    pass: Pick<ShaderPassContext, 'file' | 'segments'>,
    read: (file: string) => Promise<string | undefined>,
    resolve: (from: string, specifier: string) => Promise<string | undefined>,
    cancelled: () => boolean = () => false,
    options: VariantPragmaIncludeOptions = {},
): Promise<PassVariantGroups> {
    const groups = new Map<string, VariantGroup>();
    const locations: VariantGroupLocation[] = [];
    const pragmaSources: string[] = [];
    const eligible = new Set([normalize(pass.file)]);
    const legacy = new Set<string>();
    const sources = new Map<string, string | undefined>();
    const resolved = new Map<string, string | undefined>();
    let incomplete = false;
    let totalLength = 0;

    async function visit(file: string, source: string, offset: number, depth: number,
        mode: 'full' | 'direct-only' | 'includes-only' = 'full'): Promise<void> {
        if (source.length > maxSourceLength || (mode !== 'includes-only' && totalLength + source.length > maxTotalLength)) {
            incomplete = true;
            return;
        }
        if (mode !== 'includes-only') totalLength += source.length;
        const logical = logicalSource(source);
        let conditionalDepth = 0;
        for (const match of logical.text.matchAll(/^([ \t\uFEFF]*)#[ \t]*(\w+)\b([^\r\n]*)/gm)) {
            if (cancelled()) return;
            const [, indentation, directive, args] = match;
            if (directive === 'if' || directive === 'ifdef' || directive === 'ifndef') {
                conditionalDepth++;
            } else if (directive === 'endif') {
                if (!conditionalDepth) {
                    incomplete = true;
                    return;
                }
                conditionalDepth--;
            } else if ((directive === 'elif' || directive === 'else') && !conditionalDepth) {
                incomplete = true;
                return;
            } else if (directive === 'pragma' && mode !== 'includes-only') {
                const pragma = match[0].trimStart();
                if (!conditionalDepth) pragmaSources.push(pragma);
                else if (/^[ \t]*skip_variants\b/.test(args)) incomplete = true;
                for (const group of readVariantGroups([pragma])) {
                    if (conditionalDepth) {
                        incomplete = true;
                    } else if (!groups.has(group.id)) {
                        groups.set(group.id, group);
                        const physical = logical.offset(match.index + indentation.length);
                        locations.push({groupId: group.id, file, offset: offset + physical,
                            ...(offset === 0 ? {line: logical.line(physical)} : {})});
                    }
                }
            } else if (mode !== 'direct-only' && (directive === 'include_with_pragmas' ||
                (directive === 'include' && depth === 0 && options.legacyOrdinaryInclude))) {
                const ordinary = directive === 'include';
                const literal = /^[ \t]*(?:"([^"\r\n]+)"|<([^>\r\n]+)>)[ \t]*$/.exec(args);
                if (conditionalDepth || !literal || depth >= maxDepth) {
                    if (!ordinary) incomplete = true;
                    continue;
                }
                const specifier = literal[1] ?? literal[2];
                const key = JSON.stringify([normalize(file), specifier]);
                if (!resolved.has(key)) {
                    if (resolved.size >= maxResolutions) {
                        incomplete = true;
                        continue;
                    }
                    resolved.set(key, await resolve(file, specifier).catch(() => undefined));
                }
                if (cancelled()) return;
                const target = resolved.get(key);
                if (!target) {
                    if (!ordinary) incomplete = true;
                    continue;
                }
                if (ordinary && !options.legacyOrdinaryInclude?.(target)) continue;
                const identity = normalize(target);
                if (eligible.has(identity) || (ordinary && legacy.has(identity))) continue;
                if (!sources.has(identity) && sources.size >= maxFiles) {
                    incomplete = true;
                    continue;
                }
                const upgrade = !ordinary && legacy.has(identity);
                (ordinary ? legacy : eligible).add(identity);
                const included = upgrade ? sources.get(identity) : await read(target).catch(() => undefined);
                if (cancelled()) return;
                const usable = included !== undefined && included.length <= maxSourceLength &&
                    (upgrade || totalLength + included.length <= maxTotalLength);
                // Hold only bounded legacy headers that a later eligible edge can upgrade.
                sources.set(identity, ordinary && usable ? included : undefined);
                if (!usable) {
                    incomplete = true;
                    continue;
                }
                await visit(target, included, 0, depth + 1, ordinary ? 'direct-only' : upgrade ? 'includes-only' : 'full');
            }
        }
        if (conditionalDepth) incomplete = true;
    }

    for (const segment of pass.segments) {
        if (cancelled()) break;
        await visit(pass.file, segment.text, segment.offset, 0);
    }
    if (cancelled()) return {groups: [], locations: [], pragmaSources: [], incomplete: true};
    return {groups: [...groups.values()], locations, pragmaSources, incomplete};
}
