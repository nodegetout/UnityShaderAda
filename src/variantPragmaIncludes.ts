import {normalize} from 'node:path';
import type {ShaderPassContext} from './passContexts';
import {withoutComments} from './shader';
import {analyzePreprocessor} from './preprocessor';
import {literalIncludeSpecifier} from './preprocessorMacros';
import {readVariantPragmas, type VariantGroup} from './variantGroups';
import {isShaderTargetPragma, type ShaderTargetPragma} from './shaderTarget';
import {isRendererPragma, type RendererPragma} from './shaderRenderer';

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
    /** Unconditional pragmas and possibly applicable implicit keyword shortcuts. */
    pragmaSources: string[];
    targetPragmas: ShaderTargetPragma[];
    conditionalCompilerIncludes: boolean;
    rendererPragmas: RendererPragma[];
    rendererOrderIncomplete: boolean;
    /** Conditional, unsupported, unresolved, cancelled or bounded work was skipped. */
    incomplete: boolean;
}

export interface VariantPragmaIncludeOptions {
    /** Opt-in for older Unity versions. Return true only for project-owned ordinary headers. */
    legacyOrdinaryInclude?: (resolvedFile: string) => boolean;
    initialMacros?: ReadonlyMap<string, string>;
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

type PassSource = Pick<ShaderPassContext, 'file' | 'segments'>;
type ReadSource = (file: string) => Promise<string | undefined>;
type ResolveInclude = (from: string, specifier: string) => Promise<string | undefined>;
const includeSite = (file: string, offset: number) => normalize(file) + '\0' + offset;

/** Resolve paths using the macro definitions that precede each include. */
async function discoverComputedIncludes(pass: PassSource, read: ReadSource, resolve: ResolveInclude,
    cancelled: () => boolean, initialMacros: ReadonlyMap<string, string>) {
    const includes = new Map<string, string>();
    const stack = new Set([normalize(pass.file)]);
    const visited = new Set(stack);
    const repeated = new Set<string>();
    let totalLength = 0;

    async function visit(file: string, source: string, offset: number, macros: ReadonlyMap<string, string>) {
        if (cancelled() || source.length > maxSourceLength || totalLength + source.length > maxTotalLength) return;
        totalLength += source.length;
        const result = await analyzePreprocessor(source, macros, async (specifier, directive, state, _pragmas, computed) => {
            if (cancelled() || stack.size > maxDepth) return;
            if (computed) includes.set(includeSite(file, offset + directive), specifier);
            const target = await resolve(file, specifier);
            if (!target || cancelled()) return;
            const path = normalize(target);
            if (visited.has(path)) repeated.add(path);
            if (stack.has(path) || (!visited.has(path) && visited.size > maxFiles)) return;
            visited.add(path);
            const text = await read(target);
            if (text === undefined) return;
            stack.add(path);
            const next = await visit(path, text, 0, state);
            stack.delete(path);
            return next;
        }, undefined, undefined, true);
        return result.complete ? result.macros : undefined;
    }

    let macros = initialMacros;
    const [program, ...shared] = pass.segments;
    for (const segment of program ? [...shared, program] : []) {
        const next = await visit(pass.file, segment.text, segment.offset, macros);
        if (!next) break;
        macros = next;
    }
    for (const site of includes.keys()) {
        if (repeated.has(site.slice(0, site.indexOf('\0')))) includes.delete(site);
    }
    return includes;
}

/** Collect explicit variant groups from the pass and its unconditional pragma-include graph. */
export async function readPassVariantGroups(pass: PassSource, read: ReadSource, resolve: ResolveInclude,
    cancelled: () => boolean = () => false, options: VariantPragmaIncludeOptions = {}): Promise<PassVariantGroups> {
    const files = new Map<string, Promise<string | undefined>>();
    const paths = new Map<string, Promise<string | undefined>>();
    const readOnce: ReadSource = file => {
        const key = normalize(file);
        let result = files.get(key);
        if (!result) {
            result = read(file).catch(() => undefined);
            files.set(key, result);
        }
        return result;
    };
    const resolveOnce: ResolveInclude = async (from, specifier) => {
        const key = normalize(from) + '\0' + specifier;
        let result = paths.get(key);
        if (!result) {
            if (paths.size >= maxResolutions) return;
            result = resolve(from, specifier).catch(() => undefined);
            paths.set(key, result);
        }
        return result;
    };
    let needsComputed = false;
    const baseline = await collectPragmas(pass, readOnce, resolveOnce, cancelled, options, new Map(), () => needsComputed = true);
    if (!needsComputed || cancelled()) return baseline;
    const computed = await discoverComputedIncludes(pass, readOnce, resolveOnce, cancelled, options.initialMacros ?? new Map());
    return collectPragmas(pass, readOnce, resolveOnce, cancelled, options, computed);
}

async function collectPragmas(pass: PassSource, read: ReadSource, resolve: ResolveInclude,
    cancelled: () => boolean, options: VariantPragmaIncludeOptions, computed: ReadonlyMap<string, string>,
    missingComputed?: () => void): Promise<PassVariantGroups> {
    const groups = new Map<string, VariantGroup>();
    const locations: VariantGroupLocation[] = [];
    const pragmaSources: string[] = [];
    let conditionalCompilerIncludes = false;
    let rendererOrderIncomplete = false;
    const visited = new Set([normalize(pass.file)]);
    const resolved = new Map<string, string | undefined>();
    let incomplete = false;
    let totalLength = 0;

    async function visit(file: string, source: string, offset: number, depth: number,
        renderers: RendererPragma[], targets: ShaderTargetPragma[]): Promise<void> {
        if (source.length > maxSourceLength || totalLength + source.length > maxTotalLength) {
            incomplete = true;
            return;
        }
        totalLength += source.length;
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
            } else if (directive === 'pragma') {
                const pragma = match[0].trimStart();
                if (isShaderTargetPragma(pragma)) {
                    targets.push(conditionalDepth ? {text: pragma, possible: true} : {text: pragma});
                }
                if (isRendererPragma(pragma)) renderers.push({text: pragma, possible: conditionalDepth > 0});
                const parsed = readVariantPragmas([pragma]);
                if (!conditionalDepth || parsed.implicitKeywords.length) pragmaSources.push(pragma);
                else if (/^[ \t]*skip_variants\b/.test(args)) incomplete = true;
                for (const group of parsed.groups) {
                    if (conditionalDepth) {
                        incomplete = true;
                    } else if (!groups.has(group.id)) {
                        groups.set(group.id, group);
                        const physical = logical.offset(match.index + indentation.length);
                        locations.push({groupId: group.id, file, offset: offset + physical,
                            ...(offset === 0 ? {line: logical.line(physical)} : {})});
                    }
                }
            } else if (directive === 'include_with_pragmas' ||
                (directive === 'include' && options.legacyOrdinaryInclude)) {
                const ordinary = directive === 'include';
                const physical = offset + logical.offset(match.index + indentation.length);
                const specifier = literalIncludeSpecifier(args) ?? computed.get(includeSite(file, physical));
                if (conditionalDepth || !specifier) {
                    if (!conditionalDepth && !specifier && /^[ \t]*[A-Za-z_]/.test(args)) missingComputed?.();
                    if (!ordinary) incomplete = true;
                    else conditionalCompilerIncludes = true;
                    continue;
                }
                if (!ordinary && depth >= maxDepth) {
                    incomplete = true;
                    continue;
                }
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
                    else {
                        // A missing project header may have forwarded compiler pragmas in this Unity version.
                        conditionalCompilerIncludes = true;
                        rendererOrderIncomplete = true;
                    }
                    continue;
                }
                if (ordinary && !options.legacyOrdinaryInclude?.(target)) continue;
                const identity = normalize(target);
                if (visited.has(identity)) {
                    // The semantic preprocessor decides whether a repeated include
                    // (for example behind an include guard) actually forwards pragmas.
                    rendererOrderIncomplete = true;
                    continue;
                }
                if (depth >= maxDepth || visited.size - 1 >= maxFiles) {
                    incomplete = true;
                    continue;
                }
                visited.add(identity);
                const included = await read(target).catch(() => undefined);
                if (cancelled()) return;
                if (included === undefined) {
                    incomplete = true;
                    continue;
                }
                await visit(target, included, 0, depth + 1, renderers, targets);
            }
        }
        if (conditionalDepth) incomplete = true;
    }

    const bySegment: {renderers: RendererPragma[]; targets: ShaderTargetPragma[]}[] = [];
    for (const segment of pass.segments) {
        if (cancelled()) break;
        const entry = {renderers: [], targets: []};
        await visit(pass.file, segment.text, segment.offset, 0, entry.renderers, entry.targets);
        bySegment.push(entry);
    }
    if (cancelled()) return {groups: [], locations: [], pragmaSources: [], targetPragmas: [], conditionalCompilerIncludes,
        rendererPragmas: [], rendererOrderIncomplete: true, incomplete: true};
    const [program, ...shared] = bySegment;
    const compilationOrder = program ? [...shared, program] : [];
    return {groups: [...groups.values()], locations, pragmaSources, targetPragmas: compilationOrder.flatMap(item => item.targets),
        conditionalCompilerIncludes, rendererPragmas: compilationOrder.flatMap(item => item.renderers), rendererOrderIncomplete, incomplete};
}
