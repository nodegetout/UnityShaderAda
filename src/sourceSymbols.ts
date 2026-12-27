import { Segment, withoutComments } from './shader';

export interface SourceSymbol {
    name: string;
    kind: 'variable' | 'parameter' | 'function' | 'type';
    detail: string;
    typeDeclaration?: HlslTypeDeclaration;
    value?: {segmentOffset: number; declarationStart: number; scopeStart: number; arrayRank: number;
        ambiguous: boolean; readOnly?: true; dimensions?: string};
}

export interface HlslTypeDeclaration {
    start: number;
    end: number;
    kind: 'alias' | 'struct';
    target?: string;
    local?: true;
}

interface Token {
    text: string;
    start: number;
    end: number;
}

const identifier = /^[A-Za-z_]\w*$/;
const modifier = /^(?:const|static|uniform|volatile|extern|precise|groupshared|globallycoherent|shared|in|out|inout|linear|centroid|nointerpolation|noperspective|sample|row_major|column_major|inline|snorm|unorm)$/;
const reserved = /^(?:if|else|for|while|do|switch|case|default|break|continue|return|discard|struct|cbuffer|tbuffer|typedef|namespace|register|packoffset|true|false)$/;

function tokenize(segment: Segment): Token[] {
    const blank = (text: string) => text.replace(/[^\r\n]/g, ' ');
    const clean = withoutComments(segment.text)
        .replace(/^[ \t]*#(?:\\\r?\n|[^\r\n])*|"(?:\\.|[^"\\\r\n])*"/gm, blank);
    const tokens: Token[] = [];
    for (const match of clean.matchAll(/[A-Za-z_]\w*|::|->|[^\s]/g)) {
        const text = match[0];
        if (/^(?:(?:CG|HLSL)(?:PROGRAM|INCLUDE)|END(?:CG|HLSL))$/.test(text)) continue;
        const start = segment.offset + match.index!;
        tokens.push({text, start, end: start + text.length});
    }
    return tokens;
}

function closingTokens(tokens: Token[]): Map<number, number> {
    const closing = new Map<number, number>();
    const stack: number[] = [];
    const expected: Record<string, string> = {'(': ')', '[': ']', '{': '}'};
    for (const [index, token] of tokens.entries()) {
        if (expected[token.text]) stack.push(index);
        else if (expected[tokens[stack.at(-1)!]?.text] === token.text)
            closing.set(stack.pop()!, index);
    }
    return closing;
}

interface LocalProbe {
    name: string;
    declaration?: Token;
    kind?: LocalBinding['kind'];
    function?: {start: number; body: number; end: number};
    nonValue?: boolean;
    typeArgument?: boolean;
}

function readSymbols(segment: Segment, offset: number, global: Map<string, SourceSymbol>,
    local: Map<string, SourceSymbol>, functionsOnly: boolean, probe?: LocalProbe,
    tokens = tokenize(segment), closing = closingTokens(tokens), collect?: (token: Token, kind: 'variable' | 'type', detail: string,
        typeDeclaration?: HlslTypeDeclaration) => void) {
    const word = (index: number) => tokens[index]?.text ?? '';
    const skipTo = (from: number, limit: number, stops: string[]) => {
        let index = from;
        while (index < limit && !stops.includes(word(index))) index = (closing.get(index) ?? index) + 1;
        return index;
    };
    const bodyEnd = (index: number, limit: number) => closing.get(index) ?? limit;
    const inside = (start: number, end: number) =>
        offset >= tokens[start].end && offset < (tokens[end]?.end ?? segment.offset + segment.text.length + 1);

    function statementEnd(start: number, limit: number): number {
        if (word(start) === '{') return bodyEnd(start, limit);
        if (/^(?:if|for|while|switch)$/.test(word(start)) && word(start + 1) === '(') {
            const headerEnd = closing.get(start + 1);
            if (headerEnd === undefined) return limit;
            const end = statementEnd(headerEnd + 1, limit);
            return word(start) === 'if' && word(end + 1) === 'else' ? statementEnd(end + 2, limit) : end;
        }
        return skipTo(start, limit, [';', '}']);
    }

    function nameAfterType(from: number, limit: number) {
        let index = from;
        while (index < limit && modifier.test(word(index))) index++;
        const typeStart = index;
        if (word(index) === '::') index++;
        if (!identifier.test(word(index)) || reserved.test(word(index))) return;
        index++;
        while (word(index) === '::' && identifier.test(word(index + 1))) index += 2;
        if (word(index) === '<') {
            const argumentsStart = tokens[index].end;
            let depth = 1;
            index++;
            while (index < limit && depth && !/[;{}()]/.test(word(index))) {
                if (word(index) === '<') depth++;
                if (word(index) === '>') depth--;
                index++;
            }
            if (depth) return;
            if (probe && argumentsStart <= offset && offset < tokens[index - 1].start) probe.typeArgument = true;
        }
        if (index >= limit || !identifier.test(word(index)) || reserved.test(word(index))) return;
        if (probe && offset >= tokens[typeStart].start && offset < tokens[index - 1].end) probe.nonValue = true;
        return {index, type: tokens.slice(typeStart, index).map(token => token.text).join(''),
            modifiedType: typeStart !== from, readOnly: tokens.slice(from, typeStart).some(token => token.text === 'const')};
    }

    function addVariable(index: number, type: string, table: Map<string, SourceSymbol>, scopeStart: number,
        kind: 'variable' | 'parameter' = 'variable', readOnly = false) {
        const name = tokens[index];
        if (probe && table === local && name.text === probe.name && name.start <= offset && type !== 'void') {
            probe.declaration = name;
            probe.kind = kind;
        }
        if (table === global && type !== 'void') collect?.(name, 'variable', type);
        if (!functionsOnly && name.end < offset && type !== 'void') {
            const previous = table.get(name.text)?.value;
            const ambiguous = previous?.segmentOffset === segment.offset && previous.scopeStart === scopeStart;
            let arrayRank = 0;
            let dimensions = '';
            for (let dimension = index + 1; word(dimension) === '[';) {
                const end = closing.get(dimension);
                if (end === undefined) {
                    arrayRank = -1;
                    break;
                }
                arrayRank++;
                dimensions += tokens.slice(dimension, end + 1).map(token => token.text).join('');
                dimension = end + 1;
            }
            table.set(name.text, {name: name.text, kind, detail: type, value: {
                segmentOffset: segment.offset, declarationStart: name.start, scopeStart, arrayRank, ambiguous,
                ...(readOnly ? {readOnly: true} : {}),
                ...(/^(?:\[[1-9]\d*\])+$/.test(dimensions) ? {dimensions} : {})
            }});
        }
    }

    function variables(index: number, type: string, limit: number, table: Map<string, SourceSymbol>, scopeStart: number,
        readOnly = false) {
        let next = index;
        while (next < limit && identifier.test(word(next))) {
            const after = word(next + 1);
            if (after && !['[', ':', '=', ',', ';'].includes(after)) break;
            addVariable(next, type, table, scopeStart, 'variable', readOnly);
            const stop = skipTo(next + 1, limit, [',', ';']);
            if (word(stop) !== ',') break;
            next = stop + 1;
        }
    }

    function scan(start: number, limit: number, scope: 'global' | 'local' | 'buffer') {
        const table = scope === 'local' ? local : global;
        const scopeStart = scope === 'local' ? tokens[start - 1].start : segment.offset;
        for (let index = start; index < limit;) {
            if (scope === 'local' && tokens[index].start > offset) break;
            const token = word(index);
            if (token === '[' && closing.has(index)) {
                if (probe && tokens[index + 1]?.start === offset) probe.nonValue = true;
                index = closing.get(index)! + 1;
                continue;
            }
            if (scope === 'global' && token === 'CBUFFER_START' && word(index + 1) === '(' && closing.has(index + 1)) {
                index = closing.get(index + 1)! + 1;
                continue;
            }
            if (scope === 'global' && token === 'CBUFFER_END') {
                index++;
                continue;
            }
            if (token === 'typedef') {
                const end = skipTo(index + 1, limit, [';']);
                const alias = nameAfterType(index + 1, limit);
                if (alias && !functionsOnly && tokens[alias.index].end < offset) {
                    const name = word(alias.index);
                    const suffix = tokens.slice(alias.index + 1, end).map(token => token.text).join('');
                    const simple = word(end) === ';' && !alias.modifiedType && /^(?:\[\d+\])*$/.test(suffix);
                    const typeDeclaration: HlslTypeDeclaration = {start: tokens[index].start, end: tokens[end]?.end ?? tokens[alias.index].end,
                        kind: 'alias', ...(simple ? {target: alias.type + suffix} : {}), ...(scope === 'local' ? {local: true} : {})};
                    const detail = 'typedef ' + alias.type;
                    if (table === global) collect?.(tokens[alias.index], 'type', detail, typeDeclaration);
                    table.set(name, {name, kind: 'type', detail, typeDeclaration});
                }
                index = end + 1;
                continue;
            }

            if (token === 'struct' || token === 'cbuffer' || token === 'tbuffer') {
                const name = tokens[index + 1];
                const body = skipTo(index + 1, limit, ['{', ';']);
                if (token === 'struct' && name && identifier.test(name.text) && name.end < offset && !functionsOnly) {
                    const typeDeclaration: HlslTypeDeclaration = {kind: 'struct', start: name.start, end: name.end,
                        ...(scope === 'local' ? {local: true} : {})};
                    if (table === global) collect?.(name, 'type', 'struct', typeDeclaration);
                    table.set(name.text, {name: name.text, kind: 'type', detail: 'struct', typeDeclaration});
                }
                if (word(body) !== '{') {
                    index = body + 1;
                    continue;
                }
                const end = bodyEnd(body, limit);
                if (token !== 'struct' && scope !== 'local') scan(body + 1, end, 'buffer');
                if (token === 'struct' && identifier.test(word(end + 1)))
                    variables(end + 1, name.text, skipTo(end + 1, limit, [';']), table, scopeStart);
                index = end + 1;
                continue;
            }

            const declared = nameAfterType(index, limit);
            if (declared && word(declared.index + 1) === '(' && scope === 'global') {
                const name = tokens[declared.index];
                const open = declared.index + 1;
                const close = closing.get(open);
                if (close !== undefined) {
                    const body = skipTo(close + 1, limit, ['{', ';', '=']);
                    if (['{', ';'].includes(word(body))) {
                        global.set(name.text, {name: name.text, kind: 'function', detail: declared.type + ' function'});
                        if (word(body) === ';') {
                            index = body + 1;
                            continue;
                        }
                        const end = bodyEnd(body, limit);
                        const editingBody = inside(body, end);
                        const probingHeader = probe && tokens[open].end <= offset && offset < tokens[body].start;
                        if (!functionsOnly && (editingBody || probingHeader)) {
                            if (probe && closing.has(body))
                                probe.function = {start: tokens[index].start, body: tokens[body].start, end: tokens[end].end};
                            for (let arg = open + 1; arg < close; arg = skipTo(arg, close, [',']) + 1) {
                                const param = nameAfterType(arg, close);
                                if (param) addVariable(param.index, param.type, local, tokens[body].start, 'parameter', param.readOnly);
                            }
                            if (editingBody) scan(body + 1, end, 'local');
                        }
                        index = end + 1;
                        continue;
                    }
                }
            }

            if (scope === 'local' && token === 'for' && word(index + 1) === '(') {
                const open = index + 1;
                const close = closing.get(open);
                const body = close === undefined ? limit : close + 1;
                const end = statementEnd(body, limit);
                if (inside(open, end)) {
                    const initializer = nameAfterType(open + 1, close ?? limit);
                    if (initializer) variables(initializer.index, initializer.type, skipTo(open + 1, close ?? limit, [';']),
                        local, tokens[open].start, initializer.readOnly);
                    if (body < end && offset >= tokens[body].start) {
                        if (word(body) === '{') scan(body + 1, end, 'local');
                        else scan(body, Math.min(end + 1, limit), 'local');
                    }
                }
                index = end + 1;
                continue;
            }

            if (declared && [';', ',', ':', '[', '=', ''].includes(word(declared.index + 1))) {
                const end = skipTo(declared.index + 1, limit, [';']);
                variables(declared.index, declared.type, end, table, scopeStart, declared.readOnly);
                index = end + 1;
                continue;
            }

            const boundary = skipTo(index, limit, ['{', ';', '}']);
            if (word(boundary) === '{') {
                const end = bodyEnd(boundary, limit);
                if (scope === 'local' && inside(boundary, end)) scan(boundary + 1, end, 'local');
                index = end + 1;
            } else {
                index = boundary + 1;
            }
        }
    }

    scan(0, tokens.length, 'global');
}

export function hlslGlobalDeclarations(segment: Segment) {
    const declarations: {name: string; start: number; end: number; kind: 'variable' | 'type'; detail: string;
        typeDeclaration?: HlslTypeDeclaration}[] = [];
    readSymbols(segment, segment.offset + segment.text.length + 1, new Map(), new Map(), false,
        undefined, undefined, undefined, (token, kind, detail, typeDeclaration) => declarations.push({name: token.text, start: token.start,
            end: token.end, kind, detail, ...(typeDeclaration ? {typeDeclaration} : {})}));
    return declarations;
}

// Shared blocks precede the active program. Scope lookup gives local declarations
// precedence and recognizes globals without selecting an active shader variant.
export function visibleSourceSymbols(segments: readonly Segment[], offset: number, functionsOnly = false): SourceSymbol[] {
    const global = new Map<string, SourceSymbol>();
    const local = new Map<string, SourceSymbol>();
    const [active, ...shared] = segments;
    for (const segment of shared)
        readSymbols(segment, segment.offset + segment.text.length + 1, global, local, functionsOnly);
    if (active) readSymbols(active, offset, global, local, functionsOnly);
    return [...new Map([...global, ...local]).values()];
}

export function hlslVisibleSymbolLookup(segments: readonly Segment[]) {
    const [active, ...shared] = segments;
    const globals = new Map<string, SourceSymbol>();
    for (const segment of shared)
        readSymbols(segment, segment.offset + segment.text.length + 1, globals, new Map(), false);
    const tokens = active ? tokenize(active) : [];
    const closing = closingTokens(tokens);
    return (name: string, offset: number) => {
        const global = new Map(globals);
        const local = new Map<string, SourceSymbol>();
        if (active) readSymbols(active, offset, global, local, false, undefined, tokens, closing);
        return local.get(name) ?? global.get(name);
    };
}

export interface LocalBinding {
    name: string;
    kind: 'variable' | 'parameter';
    declaration: IdentifierRange;
    functionRange: IdentifierRange;
    range: IdentifierRange;
    references: IdentifierRange[];
}

interface IdentifierRange { start: number; end: number }

/** Probe a parsed function for declarations and identifier roles at exact source offsets. */
export function hlslLocalProbe(segment: Segment) {
    const tokens = tokenize(segment);
    const closing = closingTokens(tokens);
    return (name: string, offset: number) => {
        const probe: LocalProbe = {name};
        readSymbols(segment, offset, new Map(), new Map(), false, probe, tokens, closing);
        return probe;
    };
}

function localBinding(segment: Segment, offset: number, macroNames: ReadonlySet<string>, typeAliases?: ReadonlySet<string>) {
    const tokens = tokenize(segment);
    const closing = closingTokens(tokens);
    function probeAt(token: Token): LocalProbe {
        const probe: LocalProbe = {name: token.text};
        readSymbols(segment, token.start, new Map(), new Map(), false, probe, tokens, closing);
        if (probe.function && token.start < probe.function.body && probe.declaration?.start !== token.start)
            probe.nonValue = true;
        return probe;
    }
    const selected = tokens.findIndex(token => token.start <= offset && offset < token.end);
    const at = selected >= 0 ? selected : tokens.findIndex(token => token.end === offset && identifier.test(token.text));
    const token = tokens[at];
    const qualified = (index: number) => ['.', '::', '->'].includes(tokens[index - 1]?.text) || tokens[index + 1]?.text === '::';
    if (!token || !identifier.test(token.text) || qualified(at)) return;
    const active = probeAt(token);
    if (!active.declaration || !active.kind || !active.function || active.nonValue) return;
    const owner = active.function;
    const clean = withoutComments(segment.text);
    const body = clean.slice(owner.start - segment.offset, owner.end - segment.offset);
    // Conditionals or injected statements can change lexical bindings in another variant.
    if (/^[ \t]*#/m.test(body) || /\b(?:switch|typedef|struct)\b/.test(body)) return;
    const allMacros = new Set(macroNames);
    for (const match of clean.matchAll(/^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)/gm)) allMacros.add(match[1]);
    for (const alias of typeAliases ?? []) allMacros.delete(alias);
    const functionTokens = tokens.map((item, index) => ({item, index}))
        .filter(({item}) => owner.start <= item.start && item.end <= owner.end);
    const paired = new Set([...closing.keys(), ...closing.values()]);
    if (functionTokens.some(({item, index}) => /^[()[\]{}]$/.test(item.text) && !paired.has(index))) return;
    if (allMacros.has(token.text) || functionTokens.some(({item, index}) => !qualified(index) && allMacros.has(item.text)))
        return;
    const declaration = {start: active.declaration.start, end: active.declaration.end};
    const references: IdentifierRange[] = [];
    for (const {item, index} of functionTokens) {
        if (item.text !== token.text || qualified(index) || item.start === declaration.start) continue;
        const binding = probeAt(item);
        if (binding.declaration?.start !== declaration.start || binding.nonValue) continue;
        // A declaration-like use missed by the completion scanner can be a shadowing binding.
        const previous = tokens[index - 1]?.text;
        if (identifier.test(previous ?? '') && !reserved.test(previous)) return;
        references.push({start: item.start, end: item.end});
    }
    return {binding: {name: token.text, kind: active.kind, declaration, references,
        functionRange: {start: owner.start, end: owner.end}, range: {start: token.start, end: token.end}},
        allMacros, conflicts: new Set(functionTokens.filter(({index}) => !qualified(index)).map(({item}) => item.text))};
}

export function findLocalBinding(segment: Segment, offset: number,
    macroNames: ReadonlySet<string> = new Set(), typeAliases?: ReadonlySet<string>): LocalBinding | undefined {
    return localBinding(segment, offset, macroNames, typeAliases)?.binding;
}

const numericType = /^(?:bool|int|uint|dword|half|fixed|float|double|min16float|min10float|min16int|min12int|min16uint|float16_t|int16_t|uint16_t|int64_t|uint64_t)(?:[1-4](?:x[1-4])?)?$/;
const textureType = /^(?:RW|RasterizerOrdered)?Texture(?:1D|2D|2DMS|Cube)(?:Array)?$|^(?:RW|RasterizerOrdered)?Texture3D$/;
const renameKeywords = new Set([
    'asm', 'asm_fragment', 'auto', 'catch', 'char', 'class', 'compile', 'CompileShader', 'const_cast', 'delete',
    'dynamic_cast', 'enum', 'explicit', 'export', 'friend', 'goto', 'interface', 'long', 'mutable', 'new', 'operator',
    'private', 'protected', 'public', 'reinterpret_cast', 'short', 'signed', 'sizeof', 'static_cast', 'string',
    'template', 'this', 'throw', 'try', 'typename', 'union', 'unsigned', 'using', 'virtual', 'void',
    'matrix', 'vector', 'texture', 'line', 'lineadj', 'point', 'triangle', 'triangleadj', 'pass',
    'sampler', 'sampler1D', 'sampler2D', 'sampler3D', 'samplerCUBE', 'sampler_state', 'SamplerState',
    'SamplerComparisonState', 'Buffer', 'RWBuffer', 'StructuredBuffer', 'RWStructuredBuffer', 'ConstantBuffer',
    'ByteAddressBuffer', 'RWByteAddressBuffer', 'AppendStructuredBuffer', 'ConsumeStructuredBuffer',
    'BlendState', 'DepthStencilState', 'RasterizerState', 'DepthStencilView', 'RenderTargetView', 'DomainShader',
    'GeometryShader', 'HullShader', 'PixelShader', 'VertexShader', 'ComputeShader', 'InputPatch', 'OutputPatch',
    'PointStream', 'LineStream', 'TriangleStream', 'technique', 'technique10', 'technique11', 'stateblock', 'stateblock_state'
]);

export function isHlslIdentifierForRename(name: string) {
    return identifier.test(name) && !reserved.test(name) && !modifier.test(name) && !renameKeywords.has(name) &&
        !numericType.test(name) && !textureType.test(name);
}

export function renameLocalBinding(segment: Segment, offset: number, newName: string,
    macroNames: ReadonlySet<string> = new Set()): IdentifierRange[] | undefined {
    if (!isHlslIdentifierForRename(newName)) return;
    const result = localBinding(segment, offset, macroNames);
    if (!result || result.allMacros.has(newName)) return;
    const {binding, conflicts} = result;
    // Refuse pre-existing unqualified names anywhere in the function: a rename
    // could capture their references, or an existing binding could capture ours.
    if (newName !== binding.name && conflicts.has(newName)) return;
    return [binding.declaration, ...binding.references];
}
