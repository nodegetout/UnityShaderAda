import {bindHlslMember, HlslMemberSource} from './hlslMemberBindings';
import {scanHlslDirectives} from './hlslFunctionBindings';
import {hlslMemberAccess, hlslMemberSites, hlslMethodAt, hlslStructs, HlslStruct, HlslStructField} from './hlslMembers';
import {hlslImplicitAccess, hlslImplicitSites} from './hlslMethodFields';
import {cleanHlsl, hlslTokens} from './hlslSignatures';
import type {ShaderPassContext} from './passContexts';
import {withoutComments, type Segment} from './shader';
import type {SourceSnapshot} from './shaderRefactorIndex';

interface Span { start: number; end: number }

export interface HlslFieldSelection extends Span {
    name: string;
}

export interface HlslFieldOccurrence extends Span {
    source: SourceSnapshot;
    declaration: boolean;
}

interface IndexInputs {
    programs: readonly ShaderPassContext[];
    read: (file: string) => Promise<SourceSnapshot | undefined>;
    resolve: (file: string, specifier: string) => Promise<string | undefined>;
    cancelled: () => boolean;
    editorIncludes: boolean;
}

interface Declaration {
    owner: HlslStruct;
    field: HlslStructField;
    source: SourceSnapshot;
}

interface Site {
    occurrence: HlslFieldOccurrence;
    targets: Set<string>;
    builtin: boolean;
    unresolved: boolean;
}

interface Unit {
    source: SourceSnapshot;
    segment: HlslMemberSource;
    directives: ReturnType<typeof scanHlslDirectives>;
    fields: Declaration[];
    sites: ReturnType<typeof hlslMemberSites>;
    futureSites: ReturnType<typeof hlslMemberSites>;
    unsupportedTypes: ReadonlySet<string>;
    inheritedTypes: ReadonlySet<string>;
    pastedMacro: boolean;
    splicedCode: boolean;
}

function key(file: string, start: number) {
    return file + '\0' + start;
}

export function hlslFieldSelection(segment: Segment, offset: number): HlslFieldSelection | undefined {
    const cursor = offset - segment.offset;
    if (cursor < 0 || cursor > segment.text.length) return;
    const name = /[A-Za-z_0-9]*$/.exec(segment.text.slice(0, cursor))![0] +
        /^[A-Za-z_0-9]*/.exec(segment.text.slice(cursor))![0];
    if (!/^[A-Za-z_]\w*$/.test(name)) return;
    const access = hlslMemberAccess(segment, offset);
    if (access && access.end > access.start) return {name, start: access.start, end: access.end};
    if (!segment.text.includes('struct')) return;
    const structs = hlslStructs(segment);
    const method = hlslMethodAt(segment, offset, structs);
    const implicit = method && hlslImplicitAccess(method, offset);
    if (method && implicit && !implicit.shadowed && method.owner.fields.some(field => field.name === name))
        return {name, start: implicit.start, end: implicit.end};
    const field = structs.flatMap(struct => struct.fields)
        .find(field => field.start <= offset && offset <= field.end);
    return field && {name: field.name, start: field.start, end: field.end};
}

function usedAsMacroArgument(unit: Unit, name: string, macros: ReadonlySet<string>) {
    if (!macros.size || !unit.segment.text.includes(name)) return false;
    const text = cleanHlsl(unit.segment.text);
    if (!text.includes(name)) return false;
    const tokens = hlslTokens(text);
    const stack: boolean[] = [];
    for (const [index, token] of tokens.entries()) {
        if (token[0] === '(') stack.push(Boolean(stack.at(-1)) || macros.has(tokens[index - 1]?.[0]));
        else if (token[0] === ')') stack.pop();
        else if (token[0] === name && stack.at(-1)) return true;
    }
    return false;
}

export async function indexHlslField(selection: HlslFieldSelection, file: string, input: IndexInputs, newName?: string) {
    if (newName === selection.name) newName = undefined;
    const units = new Map<string, Unit>();
    const declarations = new Map<string, Declaration>();
    const sites = new Map<string, Site>();
    const unsafe = new Set<string>();
    const conflicts = new Set<string>();
    let incompleteSite = false;

    function record(source: SourceSnapshot, start: number, end: number, target?: string, builtin = false, unresolved = false) {
        const id = key(source.file, start);
        const site = sites.get(id) ?? {occurrence: {source, declaration: false, start, end},
            targets: new Set<string>(), builtin: false, unresolved: false};
        if (target) site.targets.add(target);
        site.builtin ||= builtin;
        site.unresolved ||= unresolved;
        sites.set(id, site);
    }

    function parse(source: SourceSnapshot, range: Segment) {
        const id = key(source.file, range.offset);
        const previous = units.get(id);
        if (previous) return previous;
        const text = source.text.slice(range.offset, range.offset + range.text.length);
        const segment = {text: withoutComments(text), offset: range.offset, uri: source.file};
        const directives = scanHlslDirectives(segment);
        const structs = hlslStructs(segment);
        const fields = structs.flatMap(owner => owner.fields.filter(field => field.name === selection.name)
            .map(field => ({owner, field, source})));
        const starts = new Set(structs.map(struct => struct.start));
        const code = cleanHlsl(text);
        const unsupportedTypes = new Set([...code.matchAll(/\bstruct\s+([A-Za-z_]\w*)(?!\w)(?!\s*;)/g)]
            .filter(match => !starts.has(range.offset + match.index)).map(match => match[1]));
        const inheritedTypes = new Set([...code.matchAll(/\bstruct\s+[A-Za-z_]\w*\s*:\s*([A-Za-z_]\w*)/g)].map(match => match[1]));
        const unit: Unit = {source, segment: {...segment, structs, uncertain: directives.ranges}, directives, fields,
            sites: hlslMemberSites(segment, selection.name), futureSites: newName ? hlslMemberSites(segment, newName) : [],
            unsupportedTypes, inheritedTypes,
            pastedMacro: /^[ \t]*#[ \t]*define\b[^\r\n]*##/m.test(segment.text.replace(/\\\r?\n/g, '')),
            splicedCode: /\\(?:\r\n|\r|\n)/.test(code)};
        units.set(id, unit);
        for (const field of fields) declarations.set(key(source.file, field.field.start), field);
        return unit;
    }

    for (const program of input.programs) {
        if (input.cancelled()) return;
        const root = await input.read(program.file);
        if (!root) continue;
        const included = new Map<string, boolean>([[root.file, false]]);
        const scope: {unit: Unit; segment: HlslMemberSource}[] = [];
        let incomplete = false;
        async function include(from: string, name: string | undefined, uncertain: boolean) {
            if (input.cancelled()) return;
            const resolved = name && await input.resolve(from, name);
            if (!resolved || included.size >= 1024) { incomplete = true; return; }
            if (included.has(resolved)) {
                incomplete ||= !included.get(resolved);
                return;
            }
            const source = await input.read(resolved);
            if (!source) { incomplete = true; return; }
            const unit = parse(source, {offset: 0, text: source.text});
            included.set(resolved, unit.directives.guarded);
            await visit(unit, uncertain);
        }
        async function visit(unit: Unit, uncertain: boolean) {
            const segment = uncertain ? {...unit.segment, uncertain: [
                {start: unit.segment.offset, end: unit.segment.offset + unit.segment.text.length}
            ]} : unit.segment;
            scope.push({unit, segment});
            incomplete ||= !unit.directives.balanced || unit.splicedCode;
            for (const directive of unit.directives.includes)
                await include(unit.source.file, directive.specifier, uncertain || directive.conditional);
        }
        if (/^CGPROGRAM\b/.test(program.segments[0]?.text ?? '') && input.editorIncludes) {
            for (const header of ['HLSLSupport.cginc', 'UnityShaderVariables.cginc']) await include(root.file, header, false);
        }
        for (const segment of program.segments) await visit(parse(root, segment), false);
        if (input.cancelled()) return;
        const macros = new Set(['UNITY_VERSION', 'SHADER_TARGET', '__FILE__', '__LINE__']);
        const unsupportedTypes = new Set<string>();
        const inheritedTypes = new Set<string>();
        for (const {unit} of scope) {
            for (const name of unit.directives.macroNames) macros.add(name);
            for (const match of unit.segment.text.matchAll(/^[ \t]*#[ \t]*pragma\s+(?:multi_compile|shader_feature)\w*([^\r\n]*)/gm)) {
                for (const name of match[1].match(/[A-Za-z_]\w*/g) ?? []) macros.add(name);
            }
            for (const match of unit.segment.text.matchAll(/^[ \t]*#[ \t]*pragma\s+kernel\s+[A-Za-z_]\w*([^\r\n]*)/gm)) {
                for (const option of match[1].trim().split(/\s+/)) {
                    const name = /^([A-Za-z_]\w*)(?:=.*)?$/.exec(option)?.[1];
                    if (name) macros.add(name);
                }
            }
            for (const type of unit.unsupportedTypes) unsupportedTypes.add(type);
            for (const type of unit.inheritedTypes) inheritedTypes.add(type);
        }
        const sources = scope.map(item => item.segment);
        const fields = scope.flatMap(item => item.unit.fields.map(field => ({field, segment: item.segment})));
        const ids = fields.map(({field}) => key(field.source.file, field.field.start));
        const unsafeMacro = scope.some(({unit}) => unit.pastedMacro ||
            unit.directives.uncertainNames.has(selection.name) || usedAsMacroArgument(unit, selection.name, macros));
        const typeCounts = new Map<string, number>();
        for (const {structs} of sources) for (const struct of structs ?? [])
            typeCounts.set(struct.type, (typeCounts.get(struct.type) ?? 0) + 1);

        for (const {field: {source, field, owner}, segment} of fields) {
            const id = key(source.file, field.start);
            const uncertain = (offset: number) => segment.uncertain?.some(span => span.start <= offset && offset < span.end);
            const ambiguousOwner = typeCounts.get(owner.type) !== 1 || unsupportedTypes.has(owner.type) ||
                inheritedTypes.has(owner.type) || owner.fields.filter(candidate => candidate.name === field.name).length !== 1;
            const implicit = hlslImplicitSites(segment, owner, field.name, macros, newName);
            if (incomplete || unsafeMacro || owner.unparsedMembers || ambiguousOwner || uncertain(field.start) || implicit.unsafe)
                unsafe.add(id);
            if (newName && (owner.fields.some(candidate => candidate.name === newName) ||
                owner.methods?.some(method => method.name === newName) || macros.has(newName) || implicit.conflict))
                conflicts.add(id);
            for (const site of implicit.sites) {
                const unresolved = incomplete || unsafeMacro || ambiguousOwner || site.unresolved ||
                    Boolean(uncertain(field.start) || uncertain(site.start));
                if (unresolved) unsafe.add(id);
                record(source, site.start, site.end, unresolved ? undefined : id, false, unresolved);
            }
        }

        for (const {unit, segment} of scope) {
            const program = [segment, ...sources.filter(candidate => candidate !== segment && candidate.uri === segment.uri)];
            for (const site of unit.sites) {
                const binding = site.access && bindHlslMember(program, segment.uri, sources, site.access, macros, true);
                const field = binding?.fields.find(field => field.name === selection.name);
                const definite = !incomplete && binding && !unsupportedTypes.has(binding.type) && (field || binding.uri === '');
                record(unit.source, site.start, site.end, field && binding ? key(binding.uri, field.start) : undefined,
                    binding?.uri === '', !definite);
                if (!definite) {
                    for (const id of ids) unsafe.add(id);
                    // A missing include can hide the selected type from this program.
                    incompleteSite ||= incomplete;
                }
            }
            if (newName && ids.length) for (const site of unit.futureSites) {
                const binding = site.access && bindHlslMember(program, segment.uri, sources, site.access, macros);
                const existing = binding?.fields.find(field => field.name === selection.name);
                if (binding && existing) conflicts.add(key(binding.uri, existing.start));
            }
        }
    }

    if (input.cancelled()) return;
    const selectedKey = key(file, selection.start);
    const selected = declarations.has(selectedKey) ? selectedKey : undefined;
    const use = sites.get(selectedKey);
    if (!selected && !use) return;
    if (!selected && (use?.targets.size !== 1 || use.builtin || use.unresolved)) return {ambiguous: true as const};
    const fieldKey = selected ?? [...(use?.targets ?? [])][0];
    const definition = declarations.get(fieldKey);
    if (!definition) return;
    const occurrences: HlslFieldOccurrence[] = [
        {source: definition.source, declaration: true, start: definition.field.start, end: definition.field.end}
    ];
    let safe = !unsafe.has(fieldKey) && !incompleteSite;
    for (const site of sites.values()) {
        if (!site.targets.has(fieldKey)) continue;
        if (site.targets.size === 1 && !site.builtin && !site.unresolved) occurrences.push(site.occurrence);
        else safe = false;
    }
    return {ambiguous: false as const, occurrences, safe, conflict: conflicts.has(fieldKey)};
}
