const identifier = /^[A-Za-z_]\w*$/;
const functionMacro = '\0function';
const tokenLimit = 4096;
const tokenPattern = /"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|0[xX][0-9a-fA-F]+[uUlL]*|0[bB][01]+[uUlL]*|\d+[uUlL]*|[A-Za-z_]\w*|&&|\|\||==|!=|<=|>=|<<|>>|##|[^\s]/g;

interface MacroToken {
    text: string;
    hidden?: ReadonlySet<string>;
    uncertain?: boolean;
}

interface FunctionMacro {
    parameters: string[];
    replacement: string;
}

export function preprocessorTokens(text: string): string[] {
    return text.match(tokenPattern) ?? [];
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

function substitute(body: string[], bindings: ReadonlyMap<string, MacroToken[]>, protectDefined: boolean) {
    if (body.length > tokenLimit) return;
    const replacement: MacroToken[] = [];
    const operand = (index: number) => bindings.get(body[index]) ?? [{text: body[index]}];
    for (let index = 0; index < body.length; index++) {
        if (body[index] === '##') return;
        const part = [...operand(index)];
        while (body[index + 1] === '##') {
            index += 2;
            if (index >= body.length || body[index] === '##') return;
            const right = operand(index);
            if (replacement.length + part.length + right.length > tokenLimit) return;
            if (!part.length || !right.length) {
                part.push(...right);
                continue;
            }
            const last = part[part.length - 1];
            const first = right[0];
            const text = last.text + first.text;
            const lexed = preprocessorTokens(text);
            if (last.uncertain || first.uncertain || lexed.length !== 1 || lexed[0] !== text ||
                text === '##' || (protectDefined && text === 'defined')) return;
            const hidden = new Set([...(last.hidden ?? [])].filter(name => first.hidden?.has(name)));
            part[part.length - 1] = {text, hidden};
            part.push(...right.slice(1));
        }
        if (replacement.length + part.length > tokenLimit) return;
        replacement.push(...part);
    }
    return replacement;
}

/** Expand preprocessing tokens while keeping the original document text and offsets intact. */
export function expandPreprocessorTokens(source: string, macros: ReadonlyMap<string, string>,
    protectDefined = false): string[] | undefined {
    let budget = tokenLimit;

    function expand(tokens: MacroToken[], depth: number): MacroToken[] | undefined {
        if (depth > 32 || tokens.length > tokenLimit) return;
        for (let index = 0; index < tokens.length;) {
            if (--budget < 0) return;
            const {text, hidden} = tokens[index];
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
                const body = preprocessorTokens(definition.replacement);
                if (body.some(token => token === '#' || token === '__VA_ARGS__' || (protectDefined && token === 'defined'))) return;
                // Only tokens hidden on both sides remain hidden through a call.
                for (const name of blocked) if (!tokens[closing].hidden?.has(name)) blocked.delete(name);
                const bindings = new Map<string, MacroToken[]>();
                for (const [parameterIndex, parameter] of definition.parameters.entries()) {
                    if (!body.includes(parameter)) continue;
                    const argument = expand(args[parameterIndex], depth + 1);
                    if (!argument) return;
                    bindings.set(parameter, argument);
                }
                const substituted = substitute(body, bindings, protectDefined);
                if (!substituted) return;
                replacement = substituted;
                replaced = closing - index + 1;
            } else {
                const body = preprocessorTokens(value);
                if (body.some(token => token === '#' || token === '##')) return;
                replacement = body.map(text => ({text}));
            }
            if (tokens.length - replaced + replacement.length > tokenLimit) return;
            blocked.add(text);
            tokens.splice(index, replaced, ...hide(replacement, blocked));
        }
        return tokens;
    }

    return expand(preprocessorTokens(source).map(text => ({text})), 0)?.map(token => token.text);
}
