import type {HlslExpressionToken} from './hlslExpression';

const identifier = /^[A-Za-z_]\w*$/;
const functionMacro = '\0function';
const tokenLimit = 4096;
const tokenPattern = /"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|0[xX][0-9a-fA-F]+[uUlL]*|0[bB][01]+[uUlL]*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[uUlLhHfF]*|[A-Za-z_]\w*|::|->|\+\+|--|(?:<<|>>|[-+*/%&|^])=|&&|\|\||==|!=|<=|>=|<<|>>|##|[^\s]/g;

interface MacroToken {
    text: string;
    start: number;
    end: number;
    spaceBefore?: boolean;
    hidden?: ReadonlySet<string>;
    uncertain?: boolean;
}

interface FunctionMacro {
    parameters: string[];
    replacement: string;
}

function tokenize(text: string, offset = 0, span?: MacroToken): MacroToken[] {
    let end = 0;
    return Array.from(text.matchAll(tokenPattern), match => {
        const spaceBefore = match.index > end;
        end = match.index + match[0].length;
        return {text: match[0], start: span?.start ?? offset + match.index, end: span?.end ?? offset + end, spaceBefore};
    });
}

export function isFunctionMacro(value: string | undefined) {
    return value?.startsWith(functionMacro) === true;
}

/** The leading parenthesis must be adjacent to the macro's name. */
export function macroDefinition(value: string) {
    if (!value.startsWith('(')) return value.trim();
    const match = /^\(([^()]*)\)(.*)$/.exec(value);
    if (!match) return functionMacro;
    const parameters = match[1].trim() ? match[1].split(',').map(item => item.trim()) : [];
    if (parameters.some(parameter => !identifier.test(parameter)) || new Set(parameters).size !== parameters.length) {
        return functionMacro;
    }
    return functionMacro + JSON.stringify({parameters, replacement: match[2].trim()} satisfies FunctionMacro);
}

function parseFunction(value: string): FunctionMacro | undefined {
    if (!isFunctionMacro(value) || value === functionMacro) return;
    try {
        const parsed: unknown = JSON.parse(value.slice(functionMacro.length));
        if (parsed && typeof parsed === 'object' && 'parameters' in parsed && 'replacement' in parsed &&
            Array.isArray(parsed.parameters) && parsed.parameters.every(name => typeof name === 'string') &&
            typeof parsed.replacement === 'string') {
            return {parameters: parsed.parameters, replacement: parsed.replacement};
        }
    } catch {
        // Invalid, variadic or otherwise unsupported definitions remain opaque.
    }
}

function argumentsAt(tokens: readonly MacroToken[], opening: number) {
    let depth = 0;
    let start = opening + 1;
    const args: MacroToken[][] = [];
    for (let index = start; index < tokens.length; index++) {
        const token = tokens[index].text;
        if (token === '(') depth++;
        if (token === ')') {
            if (depth === 0) {
                if (index > start || args.length) args.push(tokens.slice(start, index));
                return {args, closing: index};
            }
            depth--;
        }
        if (token === ',' && depth === 0) {
            args.push(tokens.slice(start, index));
            start = index + 1;
        }
    }
}

function hide(tokens: MacroToken[], names: ReadonlySet<string>) {
    return tokens.map(token => ({
        ...token,
        hidden: token.hidden ? new Set([...token.hidden, ...names]) : names
    }));
}

function substitute(body: MacroToken[], bindings: ReadonlyMap<string, MacroToken[]>,
    rawBindings: ReadonlyMap<string, MacroToken[]>, protectDefined: boolean) {
    if (body.length > tokenLimit) return;
    const operands: (MacroToken[] | undefined)[] = [];
    let substitutedLength = 0;
    for (let index = 0; index < body.length; index++) {
        const token = body[index];
        if (token.text === '##') {
            operands.push(undefined);
        } else if (token.text === '#') {
            const raw = rawBindings.get(body[++index]?.text);
            if (protectDefined || !raw || raw.some(item => item.uncertain)) return;
            // Direct stringification uses the original spelling; a forwarding
            // macro can supply arguments that were expanded before the call.
            const spelling = raw.map((item, i) => (i && item.spaceBefore ? ' ' : '') + item.text).join('');
            operands.push([{...token, text: JSON.stringify(spelling)}]);
        } else {
            const binding = bindings.get(token.text);
            substitutedLength += binding?.length ?? 1;
            if (substitutedLength > tokenLimit) return;
            if (!binding) operands.push([token]);
            else if (!binding.length) operands.push([]);
            else operands.push([{...binding[0], spaceBefore: token.spaceBefore}, ...binding.slice(1)]);
        }
    }

    const replacement: MacroToken[] = [];
    for (let index = 0; index < operands.length; index++) {
        const left = operands[index];
        if (!left) return;
        const part = [...left];
        while (index + 1 < operands.length && !operands[index + 1]) {
            index += 2;
            const right = operands[index];
            if (!right || replacement.length + part.length + right.length > tokenLimit) return;
            if (!part.length || !right.length) {
                part.push(...right);
                continue;
            }
            const last = part[part.length - 1];
            const first = right[0];
            const text = last.text + first.text;
            const lexed = tokenize(text);
            if (last.uncertain || first.uncertain || lexed.length !== 1 || lexed[0].text !== text ||
                text === '##' || (protectDefined && text === 'defined')) return;
            const hidden = new Set([...(last.hidden ?? [])].filter(name => first.hidden?.has(name)));
            part[part.length - 1] = {...last, text, hidden};
            part.push(...right.slice(1));
        }
        if (replacement.length + part.length > tokenLimit) return;
        replacement.push(...part);
    }
    return replacement;
}

function expandMacroTokens(source: string, macros: ReadonlyMap<string, string>, protectDefined = false, offset = 0) {
    let budget = tokenLimit;

    function expand(tokens: MacroToken[], depth: number): MacroToken[] | undefined {
        if (depth > 32 || tokens.length > tokenLimit) return;
        for (let index = 0; index < tokens.length;) {
            if (--budget < 0) return;
            const {text, hidden, spaceBefore} = tokens[index];
            if (protectDefined && text === 'defined') {
                index += tokens[index + 1]?.text === '(' ? 4 : 2;
                continue;
            }
            const value = macros.get(text);
            if (value?.startsWith('\0') && !isFunctionMacro(value)) {
                tokens[index] = {...tokens[index], uncertain: true};
                index++;
                continue;
            }
            if (value === undefined || hidden?.has(text)) {
                index++;
                continue;
            }

            let replaced = 1;
            let replacement: MacroToken[];
            const blocked = new Set(hidden);
            if (isFunctionMacro(value)) {
                if (tokens[index + 1]?.text !== '(') {
                    index++;
                    continue;
                }
                const definition = parseFunction(value);
                const invocation = definition && argumentsAt(tokens, index + 1);
                if (!definition || !invocation) return;
                const {args, closing} = invocation;
                if (!args.length && definition.parameters.length === 1) args.push([]);
                if (args.length !== definition.parameters.length) return;
                const body = tokenize(definition.replacement, 0, tokens[index]);
                if (body.length > tokenLimit || body.some(({text}) => text === '__VA_ARGS__' || text === '__VA_OPT__' || (protectDefined && text === 'defined'))) return;
                // Only tokens hidden on both sides remain hidden through a call.
                for (const name of blocked) if (!tokens[closing].hidden?.has(name)) blocked.delete(name);
                const rawBindings = new Map<string, MacroToken[]>();
                const bindings = new Map<string, MacroToken[]>();
                for (const [parameterIndex, parameter] of definition.parameters.entries()) {
                    const raw = args[parameterIndex];
                    rawBindings.set(parameter, raw);
                    if (!body.some((token, index) => token.text === parameter && body[index - 1]?.text !== '#')) continue;
                    const argument = expand([...raw], depth + 1);
                    if (!argument) return;
                    bindings.set(parameter, argument);
                }
                const substituted = substitute(body, bindings, rawBindings, protectDefined);
                if (!substituted) return;
                replacement = substituted;
                replaced = closing - index + 1;
            } else {
                replacement = tokenize(value, 0, tokens[index]);
                if (replacement.some(({text}) => text === '#' || text === '##')) return;
            }
            if (tokens.length - replaced + replacement.length > tokenLimit) return;
            blocked.add(text);
            if (replacement.length) replacement[0] = {...replacement[0], spaceBefore};
            tokens.splice(index, replaced, ...hide(replacement, blocked));
        }
        return tokens;
    }

    return expand(tokenize(source, offset), 0);
}

/** Expand preprocessing tokens while keeping the original document text and offsets intact. */
export function expandPreprocessorTokens(source: string, macros: ReadonlyMap<string, string>, protectDefined = false) {
    return expandMacroTokens(source, macros, protectDefined)?.map(token => token.text);
}

/** Introduced tokens use the invocation offset. Substituted source tokens retain their locations. */
export function hlslMacroExpressionTokens(source: string, offset: number, macros: ReadonlyMap<string, string>):
    HlslExpressionToken[] | undefined {
    const tokens = expandMacroTokens(source, macros, false, offset);
    if (tokens && !tokens.some(token => token.uncertain))
        return tokens.map(({text, start, end}) => ({text, start, end}));
}

/** Present a single macro invocation using the same expansion as the preprocessor. */
export function macroExpansionPreview(name: string, tail: string, macros: ReadonlyMap<string, string>): string | undefined {
    const value = macros.get(name);
    if (value === undefined || value === '\0') return;
    let input = name;
    if (isFunctionMacro(value)) {
        const matches = [...tail.slice(0, tokenLimit).matchAll(tokenPattern)];
        if (matches[0]?.[0] !== '(') return;
        const invocation = argumentsAt(matches.map(match => ({text: match[0], start: match.index, end: match.index + match[0].length})), 0);
        if (!invocation) return;
        const closing = matches[invocation.closing];
        input += tail.slice(0, closing.index + 1);
    }
    const tokens = expandMacroTokens(input, macros);
    if (!tokens || tokens.some(token => token.uncertain)) return;
    const result = tokens.map((token, index) => (index && token.spaceBefore ? ' ' : '') + token.text).join('');
    if (result.length <= tokenLimit && result !== input) return result;
}

export function literalIncludeSpecifier(argument: string) {
    const literal = /^\s*(?:"([^"\r\n\0]+)"|<([^>\r\n\0]+)>)\s*$/.exec(argument);
    return literal?.[1] ?? literal?.[2];
}

export function computedIncludeSpecifier(argument: string, macros: ReadonlyMap<string, string>) {
    const tokens = expandMacroTokens(argument, macros);
    if (!tokens?.length || tokens.some(token => token.uncertain)) return;
    if (tokens.length === 1) return literalIncludeSpecifier(tokens[0].text);
    if (tokens[0].text !== '<' || tokens.at(-1)?.text !== '>') return;
    const spelling = tokens.map((token, index) => (index && token.spaceBefore ? ' ' : '') + token.text).join('');
    return literalIncludeSpecifier(spelling);
}
