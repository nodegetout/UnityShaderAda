import {hlslIntrinsic} from './hlslBuiltinReference';
import {hlslCallArityMatches, scanHlslFunctionBindings, type HlslFunctionDeclaration} from './hlslFunctionBindings';
import type {HlslSource} from './hlslRefactorMacros';
import {withoutComments} from './shader';

const specialArgumentModes = /^(?:sincos|modf|frexp|asuint|Interlocked\w+|EvaluateAttribute\w+|Process\w+TessFactors\w*)$/;

export function hlslRefactorArgumentReader(sources: readonly HlslSource[], macros: ReadonlySet<string>) {
    const parsed = new Map<HlslSource, {text: string; bindings: ReturnType<typeof scanHlslFunctionBindings>}>();
    const names = new Map<string, readonly HlslFunctionDeclaration[] | undefined>();

    function declarations(name: string) {
        if (names.has(name)) return names.get(name);
        names.set(name, undefined);
        const pattern = new RegExp(`\\b${name}\\b`);
        const result: HlslFunctionDeclaration[] = [];
        for (const source of sources) {
            if (!pattern.test(source.text)) continue;
            const text = parsed.get(source)?.text ?? withoutComments(source.text);
            if (!pattern.test(text)) continue;
            const definitions = text.replace(/\\\r?\n/g, '').matchAll(/^[ \t]*#[ \t]*define\b[^\r\n]*/gm);
            if ([...definitions].some(definition => pattern.test(definition[0]))) return;
            const bindings = parsed.get(source)?.bindings ?? scanHlslFunctionBindings({offset: 0, text});
            parsed.set(source, {text, bindings});
            if (!bindings.balanced || bindings.uncertainNames.includes(name) ||
                bindings.calls.some(candidate => macros.has(candidate.name) && candidate.arguments.some(argument =>
                    pattern.test(text.slice(argument.start, argument.end))))) return;
            result.push(...bindings.declarations.filter(declaration => declaration.name === name));
        }
        names.set(name, result);
        return result;
    }

    return (name: string, arity: number, index: number) => {
        if (!/^[A-Za-z_]\w*$/.test(name) || macros.has(name) || specialArgumentModes.test(name)) return false;
        const candidates = declarations(name);
        if (!candidates) return false;
        const viable = candidates.filter(declaration => hlslCallArityMatches(declaration, arity));
        if (!viable.length) return Boolean(hlslIntrinsic(name)?.signatures.some(signature => signature.parameters.length === arity));
        return viable.some(declaration => !declaration.conditional) && viable.every(declaration =>
            !declaration.qualified && declaration.parameters[index].qualifier !== 'out' &&
            declaration.parameters[index].qualifier !== 'inout');
    };
}
