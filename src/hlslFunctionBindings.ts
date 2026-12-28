import {hlslRawTypeArgument} from './hlslResources';
import { cleanHlsl, hlslTokens } from './hlslSignatures';
import { hlslNumericShape } from './hlslNumericTypes';
import { hlslPragmaEntries, type HlslPragmaEntry } from './hlslPragmaEntries';
import {parseHlslParameter, type HlslParameter} from './hlslParameterSyntax';
import {hlslNamespaceAt, hlslNamespaceQualifier, hlslNamespaceScopes} from './hlslNamespaces';
import { Segment, withoutComments } from './shader';

interface OffsetRange { start: number; end: number }

export interface HlslParameterList extends OffsetRange {
    slots: OffsetRange[];
}

interface Occurrence extends OffsetRange {
    name: string;
    conditional: boolean;
}

export interface HlslFunctionDeclaration extends Occurrence {
    parameters: HlslParameter[];
    list: HlslParameterList;
    attributed?: true;
    semantic?: true;
    external?: true;
    returnType?: string;
    returnTypeRange?: OffsetRange;
    prototype: boolean;
    qualified: boolean;
    namespace?: string;
    definition?: OffsetRange & {body: number};
}

export interface HlslFunctionCall extends Occurrence {
    arguments: (OffsetRange & {type?: string})[];
    list: HlslParameterList;
    qualified: boolean;
    namespace?: string;
    namespaceQualifier?: string;
    calleeStart?: number;
    close: number;
}

export interface HlslConstructorCall extends Occurrence {
    type: string;
    arguments: HlslFunctionCall['arguments'];
    close: number;
}

export interface HlslEntryReference extends Occurrence, HlslPragmaEntry {}

export interface HlslInclude {
    start: number;
    conditional: boolean;
    specifier?: string;
    pragmas: boolean;
}

export interface HlslFunctionBindings {
    declarations: HlslFunctionDeclaration[];
    calls: HlslFunctionCall[];
    constructors: HlslConstructorCall[];
    entries: HlslEntryReference[];
    includes: HlslInclude[];
    macroNames: string[];
    uncertainNames: string[];
    balanced: boolean;
}

const identifier = /^[A-Za-z_]\w*$/;
const nonFunctions = /^(?:if|for|while|switch|return|sizeof|register|packoffset|defined)$/;
const controls = /\b(?:return|discard|if|while|for|do|else|case|switch|namespace|struct|class)\b/;
const qualifiedBy = ['.', '->', '::'];
const scalar = '(?:bool|int|uint|half|float|double|fixed|min16float|min10float|min16int|min12int|min16uint)';
const explicitType = new RegExp('^' + scalar + '(?:[1-4](?:x[1-4])?)?$');
const templateType = /^(?:vector|matrix|\w*Buffer|(?:RW)?Texture\w*|(?:Input|Output)Patch|(?:Point|Line|Triangle)Stream)$/;

export function hlslCallArityMatches(declaration: HlslFunctionDeclaration, count: number) {
    return declaration.parameters.length >= count &&
        declaration.parameters.slice(count).every(parameter => parameter.hasDefault);
}

export function hlslExactCallTypes(declaration: HlslFunctionDeclaration, types: readonly (string | undefined)[]) {
    return types.every((type, index) => type !== undefined && type === declaration.parameters[index].type &&
        !/^(?:out|inout)$/.test(declaration.parameters[index].qualifier ?? ''));
}

export function scanHlslDirectives(segment: Segment) {
    const source = withoutComments(segment.text);
    const entries: HlslEntryReference[] = [];
    const includes: HlslInclude[] = [];
    const macroNames = new Set<string>();
    const uncertainNames = new Set<string>();
    const ranges: OffsetRange[] = [];
    const lines = [...source.matchAll(/^[ \t]*#[ \t]*([A-Za-z_]\w*)\b(?:\\\r?\n|[^\r\n])*/gm)];
    const [first, second] = lines;
    const last = lines.at(-1);
    const guardName = /^[ \t]*#[ \t]*ifndef[ \t]+([A-Za-z_]\w*)[ \t]*$/.exec(first?.[0] ?? '')?.[1];
    const defName = /^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)(?:[ \t]+1)?[ \t]*$/.exec(second?.[0] ?? '')?.[1];
    let guard = Boolean(guardName && guardName === defName && last?.[1] === 'endif' &&
        !source.slice(0, first.index!).trim() && !source.slice(first.index! + first[0].length, second.index!).trim() &&
        !source.slice(last.index! + last[0].length).trim());
    if (guard) {
        // Only a true file wrapper is transparent: no alternate branch and no early close.
        let nesting = 0;
        for (const directive of lines.slice(0, -1)) {
            const command = directive[1];
            if (/^(?:if|ifdef|ifndef)$/.test(command)) nesting++;
            else if (command === 'endif' && --nesting === 0) guard = false;
            else if (nesting === 1 && /^(?:elif|else)$/.test(command)) guard = false;
        }
    }
    let depth = 0;
    let complete = true;
    for (const line of lines) {
        if (guard && (line === first || line === last)) continue;
        const command = line[1];
        const raw = line[0];
        const start = segment.offset + line.index!;
        if (/^(?:if|ifdef|ifndef)$/.test(command)) {
            if (!depth) ranges.push({start, end: Infinity});
            depth++;
        } else if (command === 'endif') {
            if (!depth) complete = false;
            else if (--depth === 0) ranges.at(-1)!.end = start;
        } else if (!depth && /^(?:else|elif)$/.test(command)) {
            complete = false;
        }
        if (command === 'pragma') {
            const references = hlslPragmaEntries(raw, start);
            if (references.length) {
                entries.push(...references.map(reference => ({...reference, conditional: depth > 0})));
                continue;
            }
        }
        if (command === 'define' || command === 'undef') {
            const name = /^[ \t]*#[ \t]*(?:define|undef)[ \t]+([A-Za-z_]\w*)/.exec(raw)?.[1];
            if (name) macroNames.add(name);
        }
        if (/^include(?:_with_pragmas)?$/.test(command)) {
            const include = /^[ \t]*#[ \t]*include(?:_with_pragmas)?[ \t]+(?:"([^"\r\n]+)"|<([^>\r\n]+)>)[ \t]*$/
                .exec(raw.replace(/\\\r?\n/g, ''));
            includes.push({start, conditional: depth > 0, specifier: include?.[1] ?? include?.[2],
                pragmas: command === 'include_with_pragmas'});
        } else {
            for (const name of raw.match(/[A-Za-z_]\w*/g) ?? []) uncertainNames.add(name);
        }
    }
    return {entries, includes, macroNames, uncertainNames, ranges, guarded: guard, balanced: complete && depth === 0};
}

function scalarLiteral(text: string): string | undefined {
    text = text.trim();
    if (/^(?:true|false)$/.test(text)) return 'bool';
    if (/^[+-]?(?:(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?|\d+[eE][+-]?\d+)[fFhHlL]?$/.test(text)) {
        return /[hH]$/.test(text) ? 'half' : /[lL]$/.test(text) ? 'double' : 'float';
    }
    const integer = /^([+-]?)([1-9]\d*|0)([uU]?)$/.exec(text);
    if (!integer) return;
    const value = Number(integer[1] + integer[2]);
    if (integer[3]) return value >= 0 && value <= 0xffffffff ? 'uint' : undefined;
    return value >= -0x80000000 && value <= 0x7fffffff ? 'int' : undefined;
}

export function scanHlslFunctionBindings(segment: Segment): HlslFunctionBindings {
    const parsed = scanHlslDirectives(segment);
    const source = cleanHlsl(segment.text, true);
    const tokens = hlslTokens(source);
    const word = (index: number) => tokens[index]?.[0] ?? '';
    const close = new Map<number, number>();
    const delimiters: {index: number; expected: string}[] = [];
    let balanced = parsed.balanced;

    for (const [index, token] of tokens.entries()) {
        const glyph = token[0];
        const resourceTemplate = glyph === '<' && hlslRawTypeArgument(word, index);
        if (resourceTemplate) {
            delimiters.push({index, expected: '>'});
            continue;
        }
        const expected = glyph === '(' ? ')' : glyph === '[' ? ']' : glyph === '{' ? '}' :
            glyph === '<' && templateType.test(word(index - 1)) ? '>' : undefined;
        if (expected) delimiters.push({index, expected});
        else if (glyph === delimiters.at(-1)?.expected) close.set(delimiters.pop()!.index, index);
        else if (')]}'.includes(glyph)) balanced = false;
    }
    balanced &&= delimiters.length === 0;

    function args(open: number, end: number): [number, number][] | undefined {
        const result: [number, number][] = [];
        let start = open + 1;
        for (let index = start; index <= end; index++) {
            if (index === end || word(index) === ',') {
                if (start < index) result.push([start, index]);
                else if (index !== end || result.length) return;
                start = index + 1;
            } else {
                index = close.get(index) ?? index;
            }
        }
        return result;
    }

    const declarations: HlslFunctionDeclaration[] = [];
    const calls: HlslFunctionCall[] = [];
    const constructors: HlslConstructorCall[] = [];
    const scopes: ('namespace' | 'type' | 'body')[] = [];
    const namespaces = hlslNamespaceScopes(segment);
    let statement = 0;
    for (let i = 0; i < tokens.length; i++) {
        const name = word(i);
        if (/^[;{}]$/.test(name) || /^(?:CG|HLSL)(?:PROGRAM|INCLUDE)$|^(?:ENDCG|ENDHLSL)$/.test(name)) {
            if (name === '{') {
                const prefix = source.slice(tokens[statement]?.index, tokens[i].index);
                const kind = /^\s*(namespace|struct|class|interface)\b/.exec(prefix)?.[1];
                scopes.push(kind === 'namespace' ? 'namespace' : kind ? 'type' : 'body');
            }
            if (name === '}') scopes.pop();
            statement = i + 1;
            continue;
        }
        if (!identifier.test(name) || nonFunctions.test(name)) continue;
        const resourceTemplate = hlslRawTypeArgument(word, i + 1);
        if (word(i + 1) === '<' && !resourceTemplate && !templateType.test(name)) {
            const tail = source.slice(tokens[i + 1].index);
            if (/^<[^;{}\r\n]+>\s*\(/.test(tail)) parsed.uncertainNames.add(name);
        }
        const generic = (name === 'vector' || name === 'matrix') && word(i + 1) === '<' ? close.get(i + 1) : undefined;
        const open = resourceTemplate?.next ?? (generic === undefined ? i + 1 : generic + 1);
        if (word(open) !== '(') continue;
        const end = close.get(open);
        if (end === undefined) {
            parsed.uncertainNames.add(name);
            continue;
        }
        const arguments_ = args(open, end);
        if (!arguments_) {
            parsed.uncertainNames.add(name);
            continue;
        }

        const start = segment.offset + tokens[i].index!;
        const declaredNamespace = namespaces.length > 1 ? hlslNamespaceAt(namespaces, start).path : '';
        const qualifier = hlslNamespaceQualifier(tokens, i);
        const namespace = declaredNamespace && (!scopes.includes('type') || qualifier !== undefined) &&
            !['.', '->'].includes(word(i - 1)) ? declaredNamespace : undefined;
        const occurrence = {name, start, end: start + name.length,
            conditional: parsed.ranges.some(range => range.start <= start && start < range.end),
            qualified: scopes.some(scope => scope !== 'body') || qualifiedBy.includes(word(i - 1))};
        const numeric = generic === undefined ? name : tokens.slice(i, open).map(token => token[0]).join('');
        const closingOffset = segment.offset + tokens[end].index + 1;
        const argumentRanges = () => arguments_.map(([first, last]) => {
            const left = tokens[first].index;
            const right = tokens[last - 1].index + word(last - 1).length;
            const constructor = explicitType.test(word(first)) && word(first + 1) === '(' && close.get(first + 1) === last - 1
                ? word(first) : undefined;
            return {start: segment.offset + left, end: segment.offset + right,
                type: constructor ?? scalarLiteral(source.slice(left, right))};
        });
        if (hlslNumericShape(numeric) && !qualifiedBy.includes(word(i - 1))) {
            constructors.push({name, type: numeric, start, end: generic === undefined ? occurrence.end : segment.offset + tokens[generic].index + 1,
                conditional: occurrence.conditional, close: closingOffset, arguments: argumentRanges()});
            if (!occurrence.qualified) continue;
        }
        if (generic !== undefined) continue;
        const list = (): HlslParameterList => ({
            start: segment.offset + tokens[open].index + 1,
            end: closingOffset - 1,
            slots: arguments_.map(([first, last]) => ({
                start: segment.offset + tokens[first - 1].index + 1, end: segment.offset + tokens[last].index
            }))
        });
        let after = end + 1;
        const semantic = word(after) === ':' && identifier.test(word(after + 1));
        if (semantic) after += 2;

        const prefix = source.slice(tokens[statement]?.index, tokens[i].index);
        const namePrefix = prefix.replace(/\[[^\]]*\]/g, '').trim();
        const returnType = /^(?:[A-Za-z_]\w*\s+)*(?:::\s*)?[A-Za-z_]\w*(?:\s*::\s*\w+)*(?:\s*<[^;{}()]+>)?(?:\s+[A-Za-z_]\w*\s*::)?$/;
        const functionLike = i > statement && returnType.test(namePrefix) && !controls.test(namePrefix);
        if (functionLike && ['{', ';'].includes(word(after))) {
            const parameters = arguments_.map(([first, last]) =>
                parseHlslParameter(source.slice(tokens[first].index, tokens[last].index), segment.offset + tokens[first].index));
            if (arguments_.length === 1 && word(arguments_[0][0]) === 'void' && arguments_[0][1] - arguments_[0][0] === 1)
                parameters.length = 0;
            if (parameters.every(item => item !== undefined)) {
                const type = namePrefix.replace(/^(?:(?:inline|static|extern|const|precise|volatile)\s+)*/, '');
                const plainType = namePrefix.replace(/^(?:(?:inline|static)\s+)*/, '');
                const typeStart = plainType === type && word(i - 1) === type ? segment.offset + tokens[i - 1].index : undefined;
                const bodyEnd = word(after) === '{' ? close.get(after) : undefined;
                const definition = bodyEnd === undefined ? undefined : {start: segment.offset + tokens[statement].index,
                    body: segment.offset + tokens[after].index, end: segment.offset + tokens[bodyEnd].index + 1};
                declarations.push({...occurrence, qualified: occurrence.qualified || scopes.includes('body'), parameters, list: list(),
                    ...(namespace && qualifier === undefined && !scopes.includes('body') ? {namespace} : {}),
                    ...(semantic ? {semantic: true} : {}), ...(prefix.includes('[') ? {attributed: true} : {}),
                    ...(/\b(?:extern|export)\b/.test(namePrefix) ? {external: true} : {}),
                    ...(/^(?:::)?[A-Za-z_]\w*(?:::[A-Za-z_]\w*)*(?:<[^;{}()]+>)?$/.test(type.replace(/\s+/g, '')) ?
                        {returnType: type.replace(/\s+/g, '')} : {}),
                    ...(typeStart === undefined ? {} : {returnTypeRange: {start: typeStart, end: typeStart + type.length}}),
                    ...(definition ? {definition} : {}), prototype: word(after) === ';'});
                continue;
            }
            parsed.uncertainNames.add(name);
            continue;
        }

        const qualifierTokens = qualifier === undefined ? 0 : qualifier.split('::').filter(Boolean).length * 2 +
            Number(qualifier.startsWith('::'));
        calls.push({...occurrence, close: closingOffset, arguments: argumentRanges(), list: list(),
            ...(namespace ? {namespace} : {}), ...(qualifier !== undefined ?
                {namespaceQualifier: qualifier, calleeStart: segment.offset + tokens[i - qualifierTokens].index} : {})});
    }
    return {declarations, calls, constructors, entries: parsed.entries, includes: parsed.includes, macroNames: [...parsed.macroNames],
        uncertainNames: [...parsed.uncertainNames], balanced};
}
