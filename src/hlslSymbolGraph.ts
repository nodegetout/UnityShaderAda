import * as path from 'node:path';
import {scanHlslFunctionBindings} from './hlslFunctionBindings';
import {hlslImplicitAccess} from './hlslMethodFields';
import {hlslMacroReplacementBindings} from './hlslMacroReplacementBindings';
import {hlslMethodAt, hlslStructs} from './hlslMembers';
import {hlslNamespaceAt, hlslNamespacePaths, hlslNamespaceQualifier, hlslNamespaceScopes} from './hlslNamespaces';
import {cleanHlsl, hlslTokens} from './hlslSignatures';
import {hlslGlobalDeclarations, hlslLocalProbe, hlslVisibleSymbolLookup, type HlslTypeDeclaration} from './sourceSymbols';
import {canonicalHlslType, hlslStructIdentity} from './hlslTypeBindings';
import type {ShaderPassContext} from './passContexts';
import {unknownMacro, type PreprocessorLine} from './preprocessor';
import {computedIncludeSpecifier, isFunctionMacro, literalIncludeSpecifier} from './preprocessorMacros';
import type {Segment} from './shader';
import {analyzeVariant, type VariantSource} from './variantAnalysis';
import type {VariantEnvironment} from './variantEnvironment';

export interface HlslGraphSite {
    file: string;
    name: string;
    start: number;
    end: number;
}

type Site = HlslGraphSite;

export interface HlslGraphDeclaration extends Site {
    kind: 'variable' | 'type' | 'macro';
    detail: string;
    local?: true;
}

export interface HlslGraphOccurrence extends Site {
    declaration: HlslGraphDeclaration;
}

export interface HlslResolvedType {
    type: string;
    declaration?: HlslGraphDeclaration;
}

interface Line {
    order: number;
    start: number;
    end: number;
    active: boolean | undefined;
}

interface Unit {
    file: string;
    offset: number;
    lines: Line[];
}

interface VisibleDeclaration {
    symbol: HlslGraphDeclaration;
    order: number;
}

export interface HlslSymbolGraph {
    root: string;
    declarations: HlslGraphDeclaration[];
    occurrences: HlslGraphOccurrence[];
    unresolved: Site[];
    sites: Site[];
    uncertain: Site[];
    dormant: Site[];
    blocked: ReadonlySet<string>;
    names: ReadonlySet<string>;
    macroNames: ReadonlySet<string>;
    possibleIncludes: ReadonlySet<string>;
    complete: boolean;
    visibleAt(file: string, offset: number, qualifier?: string): HlslGraphDeclaration[];
    resolveTypeAt(file: string, offset: number, spelling: string): HlslResolvedType | undefined;
}

interface GraphOptions {
    macros?: ReadonlyMap<string, string>;
    environment?: VariantEnvironment;
    prelude?: readonly string[];
    legacyOrdinaryPragmas?: (from: string) => boolean;
}

const identifier = /^[A-Za-z_]\w*$/;
const preprocessorOperands = new Set(['if', 'ifdef', 'ifndef', 'elif', 'include', 'include_with_pragmas', 'undef']);
const workspaceMacro = /^(?:UNITY_|SHADER_|__)/;
const binaryOperator = new Set(['+', '-', '*', '/', '%']);

const siteKey = ({file, start}: Site) => file + '\0' + start;
const qualifiedName = (scope: string, name: string) => scope ? scope + '::' + name : name;
const activeBefore = (binding: VisibleDeclaration, order: number, offset: number) =>
    binding.order < order || binding.order === order && binding.symbol.start <= offset;

function identifiers(text: string, offset: number) {
    const tokens = /"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[A-Za-z_]\w*/g;
    return Array.from(text.matchAll(tokens)).filter(match => identifier.test(match[0])).map(match =>
        ({name: match[0], start: offset + match.index, end: offset + match.index + match[0].length}));
}

function lineAt(lines: readonly Line[], offset: number) {
    let low = 0;
    let high = lines.length;
    while (low < high) {
        const middle = (low + high) >>> 1;
        if (lines[middle].start <= offset) low = middle + 1;
        else high = middle;
    }
    const found = lines[low - 1];
    return found && offset <= found.end ? found : undefined;
}

/** Capture the same projected include order and macro conditions as the shader preview. */
export async function buildHlslSymbolGraph(pass: ShaderPassContext,
    read: (file: string) => Promise<string | undefined>, resolve: (from: string, specifier: string) => Promise<string | undefined>,
    cancelled: () => boolean = () => false, options: GraphOptions = {}): Promise<HlslSymbolGraph> {
    const units = new Map<VariantSource, Map<number, Unit>>();
    const declarations: HlslGraphDeclaration[] = [];
    const occurrences: HlslGraphOccurrence[] = [];
    const sites: Site[] = [];
    const uncertain: Site[] = [];
    const dormant: Site[] = [];
    const blocked = new Set<string>();
    const names = new Set<string>();
    const declaredMacros = new Set<string>();
    const pendingIncludes = new Map<string, {file: string; specifier: string}>();
    const macroChanges: {name: string; order: number; symbol?: HlslGraphDeclaration}[] = [];
    const activeMacros = new Map<string, HlslGraphDeclaration>();
    const replacements = hlslMacroReplacementBindings();
    const globals = new Map<string, VisibleDeclaration[]>();
    const globalNames = new Set<string>();
    const unresolved: Site[] = [];
    let order = 0;

    function declare(site: Site, kind: HlslGraphDeclaration['kind'], detail: string) {
        const symbol = {...site, kind, detail};
        declarations.push(symbol);
        occurrences.push({...site, declaration: symbol});
        return symbol;
    }

    const analysis = await analyzeVariant(pass, pass.file, 0, options.macros ?? new Map(), read, resolve, cancelled,
        options.environment, options.prelude, options.legacyOrdinaryPragmas, (source, segment, observed, macros) => {
            let fileUnits = units.get(source);
            if (!fileUnits) units.set(source, fileUnits = new Map());
            let unit = fileUnits.get(segment.offset);
            if (!unit) fileUnits.set(segment.offset, unit = {file: source.file, offset: segment.offset, lines: []});
            const line = {...observed, start: segment.offset + observed.start, end: segment.offset + observed.end,
                argumentStart: observed.argumentStart === undefined ? undefined : segment.offset + observed.argumentStart,
                order: ++order};
            unit.lines.push(line);
            const start = line.argumentStart ?? line.end;
            const operand = line.text.slice(start - line.start);
            if (line.kind === 'define') {
                const name = /^[A-Za-z_]\w*/.exec(operand)?.[0];
                if (name) declaredMacros.add(name);
            }
            if (line.active === false) return;
            if ((line.kind === 'include' || line.kind === 'include_with_pragmas') && line.active === undefined) {
                const specifier = literalIncludeSpecifier(operand) ?? computedIncludeSpecifier(operand, macros);
                if (specifier) pendingIncludes.set(source.file + '\0' + specifier, {file: source.file, specifier});
            }
            const tokens = identifiers(line.kind ? operand : line.text, line.kind ? start : line.start);
            const toSite = (span: {name: string; start: number; end: number}) => ({...span, file: source.file});
            if (line.kind === 'define') {
                const head = /^[A-Za-z_]\w*(?:\(([^()]*)\))?/.exec(operand);
                if (!head || !tokens.length) return;
                const name = tokens[0].name;
                const site = toSite(tokens[0]);
                sites.push(site);
                const symbol = line.active === true && !line.continued ? declare(site, 'macro', 'HLSL macro') : undefined;
                if (symbol) activeMacros.set(name, symbol);
                else {
                    activeMacros.delete(name);
                    uncertain.push(site);
                }
                macroChanges.push({name, order: line.order, symbol});
                const parameters = new Set((head[1] ?? '').split(',').map(name => name.trim()));
                const body = tokens.filter(token => token.start >= start + head[0].length && !parameters.has(token.name));
                if (symbol) replacements.define(symbol, body.map(token => ({...toSite(token),
                    call: /^\s*\(/.test(line.text.slice(token.end - line.start))})), operand.slice(head[0].length).includes('#'));
                else for (const token of body) blocked.add(token.name);
                return;
            }
            if (line.kind && !preprocessorOperands.has(line.kind)) return;
            let opaqueArgumentEnd = 0;
            for (const [index, token] of tokens.entries()) {
                const site = toSite(token);
                names.add(site.name);
                const value = macros.get(site.name);
                const definition = activeMacros.get(site.name);
                if (line.kind) sites.push(site);
                const checkDefined = line.kind === 'ifdef' || line.kind === 'ifndef' || line.kind === 'undef' ||
                    tokens[index - 1]?.name === 'defined';
                const suffix = source.originalText.slice(site.end);
                const invocation = /^\s*\(/.test(suffix);
                if (site.start < opaqueArgumentEnd) {
                    blocked.add(site.name);
                    if (definition && value !== undefined) uncertain.push(site);
                    continue;
                }
                if (!checkDefined && invocation && isFunctionMacro(value) && value?.includes('#')) {
                    const tail = cleanHlsl(suffix.slice(0, 4096));
                    let depth = 0;
                    for (const argument of hlslTokens(tail)) {
                        if (argument[0] === '(') depth++;
                        else if (argument[0] === ')' && --depth === 0) {
                            opaqueArgumentEnd = site.end + argument.index! + 1;
                            break;
                        }
                    }
                    if (depth) opaqueArgumentEnd = site.end + tail.length;
                }
                const certain = line.active === true && value !== unknownMacro && !line.continued;
                if (!certain && (line.kind || definition || value === unknownMacro)) uncertain.push(site);
                if (!definition || value === undefined || isFunctionMacro(value) && !invocation && !checkDefined) continue;
                if (certain) occurrences.push({...site, declaration: definition});
                if (!checkDefined) replacements.expand(definition, macros, activeMacros, certain);
            }
            if (line.kind === 'undef' && tokens[0]) {
                const name = tokens[0].name;
                activeMacros.delete(name);
                macroChanges.push({name, order: line.order});
            }
        });

    replacements.finish(occurrences, sites, uncertain, dormant, blocked);

    const chunks: {source: VariantSource; unit: Unit; scopes: ReturnType<typeof hlslNamespaceScopes>}[] = [];
    type Chunk = (typeof chunks)[number];
    interface TypeBinding {
        chunk: Chunk;
        path: string;
        declaration: HlslTypeDeclaration;
        line: Line;
        site: HlslGraphDeclaration;
    }
    const types = new Map<string, TypeBinding[]>();
    const structures = new Map<string, HlslGraphDeclaration>();
    const namespaces = new Map<string, number>();
    const scopesBySource = new Map<VariantSource, ReturnType<typeof hlslNamespaceScopes>[]>();
    for (const source of analysis.sources) {
        const owner = source.includedFrom;
        const parent = owner && scopesBySource.get(owner.source)?.find(scopes => {
            const {offset, text} = scopes[0].segment;
            return offset <= owner.offset && owner.offset < offset + text.length;
        });
        const inherited = parent && owner ? hlslNamespaceAt(parent, owner.offset).path : undefined;
        const sourceScopes: ReturnType<typeof hlslNamespaceScopes>[] = [];
        scopesBySource.set(source, sourceScopes);
        for (const segment of source.segments) {
            const unit = units.get(source)?.get(segment.offset);
            if (!unit || cancelled()) continue;
            const scopes = hlslNamespaceScopes(segment, inherited);
            sourceScopes.push(scopes);
            const chunk = {source, unit, scopes};
            chunks.push(chunk);
            for (const scope of scopes.slice(1)) {
                const where = lineAt(unit.lines, scope.segment.offset);
                if (scope.path && where?.active === true)
                    namespaces.set(scope.path, Math.min(namespaces.get(scope.path) ?? Infinity, where.order));
            }
            for (const {path, segment} of scopes) for (const item of hlslGlobalDeclarations(segment)) {
                const where = lineAt(unit.lines, item.start);
                if (!where || hlslNamespaceAt(scopes, item.start).path !== path) continue;
                const site = {...item, file: source.file};
                if (item.typeDeclaration) {
                    const key = qualifiedName(path, item.name);
                    const entries = types.get(key) ?? [];
                    entries.push({chunk, path, declaration: item.typeDeclaration, line: where, site});
                    types.set(key, entries);
                }
                sites.push(site);
                if (where.active !== true) {
                    uncertain.push(site);
                    continue;
                }
                const symbol = declare(site, item.kind, item.detail);
                const key = qualifiedName(path, item.name);
                const entries = globals.get(key) ?? [];
                entries.push({symbol, order: where.order});
                globals.set(key, entries);
                globalNames.add(item.name);
            }
        }
    }

    const macroNames = new Set(macroChanges.map(change => change.name));
    const macroSites = new Set(occurrences.filter(item => item.declaration.kind === 'macro').map(siteKey));
    const uncertainMacroSites = new Set(uncertain.map(siteKey));
    const declaredSites = new Set(declarations.map(siteKey));
    const bindingsAt = (name: string, line: Line, offset: number) => {
        const matches = (globals.get(name) ?? []).filter(binding => activeBefore(binding, line.order, offset));
        return new Map(matches.map(({symbol}) => [siteKey(symbol), symbol]));
    };
    const definitionAt = (name: string, line: Line, offset: number, scope: string, qualifier?: string) => {
        const paths = hlslNamespacePaths(scope, qualifier);
        const namespace = qualifier === undefined ? undefined : paths.find(candidate =>
            !candidate || (namespaces.get(candidate) ?? Infinity) <= line.order);
        const owners = qualifier === undefined ? paths : namespace === undefined ? [] : [namespace];
        for (const owner of owners) {
            const unique = bindingsAt(qualifiedName(owner, name), line, offset);
            if (unique.size) return unique.size === 1 ? unique.values().next().value : undefined;
        }
    };
    for (const {source, unit, scopes} of chunks) for (const scope of scopes) {
        if (cancelled()) break;
        const {segment} = scope;
        const clean = cleanHlsl(segment.text);
        const tokens = hlslTokens(clean);
        const structs = hlslStructs(segment);
        const fields = new Set(structs.flatMap(owner => owner.fields.map(field => field.start)));
        const functions = scanHlslFunctionBindings(segment).declarations;
        const functionNames = new Set(functions.map(functionScope => functionScope.name));
        const labels = new Set(functions.flatMap(functionScope => [functionScope.start,
            ...functionScope.parameters.map(parameter => parameter.nameRange.start)]));
        const probe = hlslLocalProbe(segment);
        const tokenSite = (token: RegExpMatchArray) => ({file: source.file, name: token[0],
            start: segment.offset + token.index!, end: segment.offset + token.index! + token[0].length});
        const qualifierMayExpand = (index: number) => {
            for (let cursor = index - 2; cursor >= 0 && tokens[cursor + 1][0] === '::' && identifier.test(tokens[cursor][0]); cursor -= 2) {
                const key = siteKey(tokenSite(tokens[cursor]));
                if (macroSites.has(key) || uncertainMacroSites.has(key)) return true;
            }
            return false;
        };
        for (const [index, token] of tokens.entries()) {
            if (!identifier.test(token[0])) continue;
            const site = tokenSite(token);
            const where = lineAt(unit.lines, site.start);
            if (!where || where.active === false || hlslNamespaceAt(scopes, site.start) !== scope ||
                macroSites.has(siteKey(site)) || declaredSites.has(siteKey(site))) continue;
            const before = tokens[index - 1]?.[0];
            const after = tokens[index + 1]?.[0];
            if (before !== '.' && before !== '->') names.add(site.name);
            if (before === '.' || before === '->' || before === 'namespace' || after === '::' ||
                fields.has(site.start) || labels.has(site.start) || /^SV_/i.test(site.name)) continue;
            sites.push(site);
            const qualifier = hlslNamespaceQualifier(tokens, index);
            const definition = definitionAt(site.name, where, site.start, scope.path, qualifier);
            if (where.active === undefined || qualifier !== undefined && qualifierMayExpand(index)) {
                uncertain.push(site);
                continue;
            }
            const sibling = tokens[index - 2];
            const plainOperand = Boolean(sibling && binaryOperator.has(before) && [';', ')'].includes(after) &&
                definitionAt(sibling[0], where, segment.offset + sibling.index!, scope.path,
                    hlslNamespaceQualifier(tokens, index - 2))?.kind === 'variable');
            if (!definition && !plainOperand && !(globalNames.has(site.name) || activeMacros.has(site.name) || macroNames.has(site.name))) continue;
            const local = probe(site.name, site.start);
            if (qualifier === undefined && local.declaration && !local.nonValue) {
                const declaration = {...local.declaration, file: site.file, name: site.name, kind: 'variable' as const,
                    detail: 'HLSL local', local: true as const};
                occurrences.push({...site, declaration});
                continue;
            }
            if (definition?.kind === 'variable' && !local.nonValue && after !== '(') {
                const method = hlslMethodAt(segment, site.start, structs);
                if (qualifier === undefined && method?.owner.fields.some(field => field.name === site.name) && hlslImplicitAccess(method, site.start)) continue;
                occurrences.push({...site, declaration: definition});
            } else if (definition?.kind === 'type' && (qualifier !== undefined || local.nonValue || before === '(' || after === '(' || identifier.test(after ?? '') ||
                before === '<' || before === ',' || before === 'typedef' || before === 'struct')) {
                occurrences.push({...site, declaration: definition});
            } else if (plainOperand && !definition && local.function && !functionNames.has(site.name) && !workspaceMacro.test(site.name) &&
                !globalNames.has(site.name) && !macroNames.has(site.name)) unresolved.push(site);
        }
    }

    function positionsAt(file: string, offset: number) {
        const candidates = chunks.filter(chunk => chunk.source.file === path.normalize(file))
            .flatMap(chunk => {
                const line = lineAt(chunk.unit.lines, offset);
                return line ? [{line, chunk, scope: hlslNamespaceAt(chunk.scopes, offset).path}] : [];
            });
        return candidates;
    }

    function visibleAt(file: string, offset: number, qualifier?: string) {
        const candidates = positionsAt(file, offset);
        if (candidates.length !== 1 || candidates[0].line.active === false) return [];
        const {line: where, scope} = candidates[0];
        const visible = new Map<string, HlslGraphDeclaration>();
        for (const name of globalNames) {
            const definition = definitionAt(name, where, offset, scope, qualifier);
            if (definition) visible.set(name, definition);
        }
        if (qualifier !== undefined) return [...visible.values()];
        const macros = new Map<string, HlslGraphDeclaration>();
        for (const change of macroChanges) {
            if (change.order >= where.order) break;
            if (change.symbol) macros.set(change.name, change.symbol);
            else macros.delete(change.name);
        }
        return [...new Map([...visible, ...macros]).values()];
    }

    const typeMacros = new Set([...declaredMacros, ...(options.macros?.keys() ?? [])]);
    const localTypes = new Map<Segment, ReturnType<typeof hlslVisibleSymbolLookup>>();
    function resolveType(spelling: string, chunk: Chunk, position: number, depth: number): string | undefined {
        const line = lineAt(chunk.unit.lines, position);
        if (line?.active !== true || depth >= 16) return;
        const scope = hlslNamespaceAt(chunk.scopes, position);
        return canonicalHlslType(spelling, typeMacros, name => {
            const separator = name.lastIndexOf('::');
            if (separator < 0 && /\btypedef\b/.test(scope.segment.text)) {
                let lookup = localTypes.get(scope.segment);
                if (!lookup) {
                    lookup = hlslVisibleSymbolLookup([scope.segment]);
                    localTypes.set(scope.segment, lookup);
                }
                const local = lookup(name, position)?.typeDeclaration;
                if (local?.local) {
                    const declarationLine = lineAt(chunk.unit.lines, local.start);
                    if (local.kind !== 'alias' || !local.target || local.end > position || declarationLine?.active !== true) return {};
                    return {type: resolveType(local.target, chunk, local.start, depth + 1)};
                }
            }
            const qualifier = separator < 0 ? undefined : separator === 0 ? '::' : name.slice(0, separator);
            const leaf = separator < 0 ? name : name.slice(separator + 2);
            for (const owner of hlslNamespacePaths(scope.path, qualifier)) {
                const entries = types.get(qualifiedName(owner, leaf)) ?? [];
                const available = entries.filter(binding => binding.line.order < line.order ||
                    binding.line.order === line.order && binding.declaration.end <= position);
                if (!available.length) continue;
                const [binding] = available;
                if (available.length !== 1 || binding.line.active !== true) return {};
                if (binding.declaration.kind === 'struct') {
                    const identity = hlslStructIdentity(binding.site.file, binding.path, binding.site.start);
                    structures.set(identity, binding.site);
                    return {type: identity};
                }
                const target = binding.declaration.target;
                return {type: target && resolveType(target, binding.chunk, binding.declaration.start, depth + 1)};
            }
        });
    }

    function resolveTypeAt(file: string, offset: number, spelling: string): HlslResolvedType | undefined {
        if (!analysis.complete || !analysis.sources.length) return;
        const positions = positionsAt(file, offset);
        if (positions.length !== 1) return;
        const type = resolveType(spelling, positions[0].chunk, offset, 0);
        if (!type) return;
        const declaration = structures.get(type.replace(/(?:\[\d+\])+$/, ''));
        return declaration ? {type, declaration} : {type};
    }

    const possibleIncludes = new Set<string>();
    for (const {file, specifier} of pendingIncludes.values()) {
        if (cancelled()) break;
        const target = await resolve(file, specifier);
        if (target) possibleIncludes.add(path.normalize(target));
    }
    const unsupported = chunks.some(({scopes}) => /\b(?:namespace\s+\w+\s*=|enum\b|class\b|interface\b|using\b)/.test(cleanHlsl(scopes[0].segment.text)));
    return {root: path.normalize(pass.file), declarations, occurrences, sites, uncertain, dormant, blocked, names,
        macroNames: declaredMacros, possibleIncludes,
        unresolved: analysis.complete && !uncertain.length && !unsupported ? unresolved : [], complete: analysis.complete, visibleAt, resolveTypeAt};
}

export function hlslGraphOccurrence(graph: HlslSymbolGraph, file: string, offset: number) {
    const candidates = graph.occurrences.filter(site => site.file === path.normalize(file) && site.start <= offset && offset <= site.end);
    const first = candidates[0];
    return first && new Set(candidates.map(item => siteKey(item.declaration))).size === 1 &&
        !graph.uncertain.some(item => siteKey(item) === siteKey(first)) ? first : undefined;
}

export function indexHlslSymbol(graphs: readonly HlslSymbolGraph[], file: string, offset: number, newName?: string,
    preferred?: HlslGraphOccurrence) {
    const choices = graphs.map(graph => hlslGraphOccurrence(graph, file, offset)).filter(site => site !== undefined);
    const chosen = preferred ?? (new Set(choices.map(site => siteKey(site.declaration))).size === 1 && !graphs.some(graph =>
        graph.uncertain.some(site => site.file === path.normalize(file) && site.start <= offset && offset <= site.end)) ? choices[0] : undefined);
    if (!chosen || chosen.declaration.local) return;
    const identity = siteKey(chosen.declaration);
    const occurrences = new Map<string, HlslGraphOccurrence>();
    const related = graphs.filter(graph => graph.declarations.some(item => siteKey(item) === identity));
    for (const graph of related) for (const site of graph.occurrences) {
        if (siteKey(site.declaration) === identity) occurrences.set(siteKey(site), site);
    }
    if (!occurrences.size) return;
    const knownFiles = new Set([...occurrences.values()].map(site => site.file));
    const ambiguous = new Set<string>();
    for (const graph of graphs) {
        for (const site of graph.occurrences) if (occurrences.has(siteKey(site)) && siteKey(site.declaration) !== identity) ambiguous.add(siteKey(site));
        for (const site of graph.uncertain) if (occurrences.has(siteKey(site))) ambiguous.add(siteKey(site));
    }
    const safe = !ambiguous.size && related.every(graph => graph.complete && !graph.blocked.has(chosen.name) &&
        !graph.dormant.some(site => site.name === chosen.name && !occurrences.has(siteKey(site))) &&
        !graph.uncertain.some(site => site.name === chosen.name) && !graph.sites.some(site => site.name === chosen.name &&
            !graph.occurrences.some(bound => siteKey(bound) === siteKey(site)))) && graphs.every(graph =>
        ![...graph.possibleIncludes].some(file => knownFiles.has(file)) && (graph.complete ||
            !graph.sites.some(site => site.name === chosen.name && !graph.occurrences.some(bound => siteKey(bound) === siteKey(site)))));
    const conflict = Boolean(newName && newName !== chosen.name && related.some(graph =>
        graph.names.has(newName) || graph.macroNames.has(newName) || graph.blocked.has(newName) ||
        graph.dormant.some(site => site.name === newName)));
    return {chosen, occurrences: [...occurrences.values()].filter(site => !ambiguous.has(siteKey(site))), related, safe, conflict};
}
