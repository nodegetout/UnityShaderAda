import {hlslIntrinsic} from './hlslBuiltinReference';
import {hlslCallArityMatches, scanHlslFunctionBindings} from './hlslFunctionBindings';
import {hlslNumericLiteral, hlslNumericShape} from './hlslNumericTypes';
import type {HlslSource} from './hlslRefactorMacros';
import {cleanHlsl, hlslTokens} from './hlslSignatures';
import {withoutComments, type Segment} from './shader';
import {findLocalBinding, hlslLocalProbe, hlslVisibleSymbolLookup, type LocalBinding} from './sourceSymbols';

const identifier = /^[A-Za-z_]\w*$/;
const qualifiedBy = ['.', '->', '::'];
const controls = /^(?:if|while|for|switch|return|else)$/;
const assignment = /^(?:=(?!=)|(?:[+\-*/%&|^]|<<|>>)=|\+\+|--)/;
const specialArgumentModes = /^(?:sincos|modf|frexp|asuint|Interlocked\w+|EvaluateAttribute\w+|Process\w+TessFactors\w*)$/;
const numericType = /^(?:const\s+)?([A-Za-z_]\w*(?:\s*<[^<>]+>)?)$/;
const initializerTokens = /0[xX][0-9a-fA-F]+[uUlL]*|0[bB][01]+[uUlL]*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[uUlLhHfF]*|[A-Za-z_]\w*|\+\+|--|(?:<<|>>|[+\-*/%&|^])=|&&|\|\||==|!=|<=|>=|<<|>>|\S/g;
const pureOperator = /^(?:[-+*/%~!<>&|^?:]|&&|\|\||==|!=|<=|>=|<<|>>)$/;

/** Get the local variables an initializer would read at each use site. */
function initializerDependencies(text: string) {
    const dependencies = new Set<string>();
    const tokens = [...text.matchAll(initializerTokens)];
    const groups: string[] = [];
    for (let index = 0; index < tokens.length; index++) {
        const word = tokens[index][0];
        const next = tokens[index + 1]?.[0] ?? '';
        const previous = tokens[index - 1]?.[0];
        if (hlslNumericLiteral(word) || pureOperator.test(word)) continue;
        if (word === '(' || word === '[') groups.push(word === '(' ? ')' : ']');
        else if (word === ')' || word === ']') {
            if (groups.pop() !== word) return;
        } else if (word === ',') {
            if (!groups.length) return;
        } else if (word === '.') {
            if (!/^(?:[xyzw]{1,4}|[rgba]{1,4}|(?:_m?\d\d){1,4})$/.test(next) || tokens[index + 2]?.[0] === '(') return;
            index++;
        } else if (identifier.test(word)) {
            if ((word === 'vector' || word === 'matrix') && next === '<') {
                const end = tokens.findIndex((token, at) => at > index && token[0] === '>');
                if (end > index && hlslNumericShape(tokens.slice(index, end + 1).map(token => token[0]).join(''))) {
                    if (tokens[end + 1]?.[0] !== '(' && !(previous === '(' && tokens[end + 1]?.[0] === ')')) return;
                    index = end;
                    continue;
                }
            }
            if (hlslNumericShape(word)) {
                if (next !== '(' && !(previous === '(' && next === ')')) return;
            } else {
                if (next === '(') return;
                dependencies.add(word);
            }
        } else return;
    }
    if (!groups.length) return dependencies;
}

interface Span {start: number; end: number}

export function inlineHlslLocal(segment: Segment, binding: LocalBinding, sources: readonly HlslSource[],
    macros: ReadonlySet<string>): {removal: Span & {newText: string}; replacements: readonly Span[]; text: string} | undefined {
    if (binding.kind !== 'variable' || !binding.references.length) return;
    const {start: offset, end} = binding.functionRange;
    if (end - offset > 32768) return;
    const text = segment.text.slice(offset - segment.offset, end - segment.offset);
    const fn = {offset, text};
    const clean = cleanHlsl(text, true);
    const tokens = hlslTokens(clean);
    const scan = scanHlslFunctionBindings(fn);
    if (!scan.balanced || tokens.length > 4096 || /\b(?:precise|volatile|goto|asm|__LINE__|__FILE__)\b/.test(clean) ||
        /^[ \t]*#|\\(?:\r\n|\r|\n)/m.test(withoutComments(text)) || tokens.some(token => macros.has(token[0]))) return;
    const word = (index: number) => tokens[index]?.[0] ?? '';
    const closing = new Map<number, number>();
    const stack: number[] = [];
    const enclosure: (number | undefined)[] = [];
    const expected: Record<string, string> = {'(': ')', '[': ']', '{': '}'};
    const at = new Map<number, number>();
    for (const [index, token] of tokens.entries()) {
        at.set(offset + token.index, index);
        enclosure.push(stack.at(-1));
        if (expected[token[0]]) stack.push(index);
        else if (expected[word(stack.at(-1)!)] === token[0]) closing.set(stack.pop()!, index);
    }
    const name = at.get(binding.declaration.start);
    if (name === undefined || word(name + 1) !== '=' || word(name + 2) === '=') return;
    let first = name - 1;
    while (first > 0 && !/^[{};]$/.test(word(first - 1))) first--;
    const start = tokens[first]?.index;
    if (start === undefined || !/^[{};]$/.test(word(first - 1)) || enclosure[first] !== enclosure[name] ||
        word(enclosure[first] ?? -1) !== '{') return;
    const type = numericType.exec(clean.slice(start, tokens[name].index).trim())?.[1].replace(/\s/g, '');
    if (!type || !hlslNumericShape(type)) return;
    let semicolon = name + 2;
    while (semicolon < tokens.length && word(semicolon) !== ';' && word(semicolon) !== '}') {
        semicolon = (closing.get(semicolon) ?? semicolon) + 1;
    }
    if (word(semicolon) !== ';' || enclosure[semicolon] !== enclosure[name]) return;
    const finish = tokens[semicolon].index + 1;
    const statement = text.slice(start, finish);
    if (withoutComments(statement) !== statement) return;
    const initializer = text.slice(tokens[name + 1].index + 1, finish - 1).trim();
    if (!initializer || initializer.length > 2048) return;
    const dependencies = initializerDependencies(initializer);
    if (!dependencies || dependencies.has(binding.name)) return;
    const probe = hlslLocalProbe(fn);
    const lookup = hlslVisibleSymbolLookup([fn]);
    const starts = scan.calls.flatMap(call => call.arguments.map((argument, index) => ({call, argument, index})));
    const constructors = scan.constructors.flatMap(call => call.arguments);
    const parsed = new Map<HlslSource, ReturnType<typeof scanHlslFunctionBindings>>();

    function acceptsInput(call: typeof scan.calls[number], index: number) {
        if (call.qualified || call.conditional || macros.has(call.name) || specialArgumentModes.test(call.name)) return false;
        const namePattern = new RegExp(`\\b${call.name}\\b`);
        const declarations = [];
        for (const source of sources) {
            const cleanSource = withoutComments(source.text);
            if (!namePattern.test(cleanSource)) continue;
            const definitions = cleanSource.replace(/\\\r?\n/g, '').matchAll(/^[ \t]*#[ \t]*define\b[^\r\n]*/gm);
            if ([...definitions].some(definition => namePattern.test(definition[0]))) return false;
            let functions = parsed.get(source);
            if (!functions) {
                functions = scanHlslFunctionBindings({offset: 0, text: cleanSource});
                parsed.set(source, functions);
            }
            if (!functions.balanced || functions.uncertainNames.includes(call.name)) return false;
            if (functions.calls.some(candidate => macros.has(candidate.name) && candidate.arguments.some(argument =>
                namePattern.test(cleanSource.slice(argument.start, argument.end))))) return false;
            declarations.push(...functions.declarations.filter(declaration => declaration.name === call.name &&
                hlslCallArityMatches(declaration, call.arguments.length)));
        }
        if (!declarations.length) return Boolean(hlslIntrinsic(call.name)?.signatures
            .some(signature => signature.parameters.length === call.arguments.length));
        return declarations.some(declaration => !declaration.conditional) && declarations.every(declaration =>
            !declaration.qualified && declaration.parameters[index].qualifier !== 'out' &&
            declaration.parameters[index].qualifier !== 'inout');
    }

    function readable(span: Span) {
        let left = at.get(span.start);
        if (left === undefined) return false;
        let right = left + 1;
        for (let depth = 0; depth < 32; depth++) {
            if (word(right) === '.' && identifier.test(word(right + 1))) right += 2;
            else if (word(right) === '[' && closing.has(right)) right = closing.get(right)! + 1;
            else if (word(left - 1) === '(' && closing.get(left - 1) === right &&
                (!identifier.test(word(left - 2)) || /^(?:return|else)$/.test(word(left - 2))) &&
                !['>', ']', ')'].includes(word(left - 2))) {
                left--;
                right++;
            } else break;
            if (depth === 31) return false;
        }
        if (tokens[right] && assignment.test(clean.slice(tokens[right].index, tokens[right].index + 3))) return false;
        let prefix = tokens[left].index;
        while (prefix > 0 && /\s/.test(clean[prefix - 1])) prefix--;
        const before = clean.slice(Math.max(0, prefix - 2), prefix);
        if ((before === '++' || before === '--') && clean[prefix - 3] !== before[0]) return false;
        if (word(right) === '(') return false;
        const open = enclosure[left];
        if (open === undefined || word(open) !== '(' || !['(', ','].includes(word(left - 1)) ||
            ![')', ','].includes(word(right))) return true;
        const callee = word(open - 1);
        if (controls.test(callee) || (!identifier.test(callee) && !['>', ']', ')'].includes(callee))) return true;
        const from = offset + tokens[left].index;
        const to = offset + tokens[right - 1].index + word(right - 1).length;
        if (constructors.some(argument => argument.start === from && argument.end === to)) return true;
        const argument = starts.find(entry => entry.argument.start === from && entry.argument.end === to);
        return Boolean(argument && acceptsInput(argument.call, argument.index));
    }

    function readsOnly(local: LocalBinding) {
        const references = new Set(local.references.map(reference => reference.start));
        return tokens.every((token, index) => {
            const position = offset + token.index;
            if (token[0] !== local.name || position === local.declaration.start ||
                qualifiedBy.includes(word(index - 1)) || word(index + 1) === '::') return true;
            const resolved = probe(local.name, position);
            return resolved.declaration?.start !== local.declaration.start ||
                (references.has(position) && readable({start: position, end: position + local.name.length}));
        });
    }

    if (!readsOnly(binding)) return;
    for (const dependency of dependencies) {
        const use = offset + tokens[name + 1].index + 1;
        const original = probe(dependency, use).declaration;
        const symbol = lookup(dependency, use);
        if (!original || !symbol || !hlslNumericShape(symbol.detail)) return;
        const stable = findLocalBinding(fn, original.start, macros);
        if (!stable || stable.declaration.start !== original.start || !readsOnly(stable) ||
            binding.references.some(reference => probe(dependency, reference.start).declaration?.start !== original.start)) return;
    }

    const lineStart = Math.max(text.lastIndexOf('\n', start - 1), text.lastIndexOf('\r', start - 1)) + 1;
    const trailing = /^[ \t]*(?:\r\n|\r|\n|$)/.exec(text.slice(finish));
    const ownLine = trailing && /^[ \t]*$/.test(text.slice(lineStart, start));
    const from = ownLine ? lineStart : start;
    const to = finish + (ownLine ? trailing[0].length : 0);
    const usesLineNumber = [segment, ...sources].some(source => /\b__LINE__\b/.test(withoutComments(source.text)));
    const newText = usesLineNumber ? (text.slice(from, to).match(/\r\n|\r|\n/g) ?? []).join('') : '';
    const removal = {start: offset + from, end: offset + to, newText};
    const expression = usesLineNumber ? initializer.replace(/\r\n|\r|\n/g, ' ') : initializer;
    // Preserve assignment-time conversion, overload selection and precedence.
    return {removal, replacements: binding.references, text: `((${type})(${expression}))`};
}
