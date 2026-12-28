import {hlslNamespacePaths, joinHlslNamespace} from './hlslNamespaces';

import {hlslMacroExpressionTokens} from './preprocessorMacros';
import type {HlslHalfType} from './variantEnvironment';

const numeric = /^(?:bool|int|uint|float|double|min16float)(?:[2-4](?:x[2-4])?)?$/;
const bareHalf = /^half(?:[2-4](?:x[2-4])?)?$/;
const scalar = /^(?:bool|int|uint|float|double|min16float)$/;
const namePath = /^(?:::)?[A-Za-z_]\w*(?:::[A-Za-z_]\w*)*$/;
const arraySuffix = /(?:\[[1-9]\d*\])+$/;
const structPrefix = '\0struct\0';

export type HlslTypeLookup = (name: string) => {type?: string} | undefined;

export function hlslTypeUsesMacro(spelling: string, macros: ReadonlySet<string>) {
    return (spelling.match(/[A-Za-z_]\w*/g) ?? []).some(name => macros.has(name));
}

export function expandHlslType(spelling: string, macros: ReadonlySet<string>, values?: ReadonlyMap<string, string>) {
    if (!hlslTypeUsesMacro(spelling, macros)) return spelling;
    const expanded = values && hlslMacroExpressionTokens(spelling, 0, values);
    if (expanded?.length && !expanded.some((token, index) =>
        /[A-Za-z0-9_]$/.test(expanded[index - 1]?.text ?? '') && /^[A-Za-z0-9_]/.test(token.text)))
        return expanded.map(token => token.text).join('');
}

export function canonicalHlslType(spelling: string, macros: ReadonlySet<string>, lookup: HlslTypeLookup, halfType?: HlslHalfType): string | undefined {
    if (hlslTypeUsesMacro(spelling, macros)) return;
    const dimensions = arraySuffix.exec(spelling)?.[0] ?? '';
    const original = dimensions ? spelling.slice(0, -dimensions.length) : spelling;
    const base = halfType && halfType !== 'half'
        ? original.replace(/^(?:half|fixed)(?=(?:[2-4](?:x[2-4])?)?$)/, halfType) : original;
    if (numeric.test(base) || halfType === 'half' && bareHalf.test(base)) return base + dimensions;
    const vector = /^vector<([^,]+),([2-4])>$/.exec(base);
    const matrix = /^matrix<([^,]+),([2-4]),([2-4])>$/.exec(base);
    const generic = vector ?? matrix;
    if (generic) {
        const element = canonicalHlslType(generic[1], macros, lookup, halfType);
        if (!element || !scalar.test(element) && !(halfType === 'half' && element === 'half')) return;
        return element + generic[2] + (matrix ? 'x' + matrix[3] : '') + dimensions;
    }
    if (!namePath.test(base)) return;
    const type = lookup(base)?.type;
    if (!type) return;
    const innerDimensions = arraySuffix.exec(type)?.[0] ?? '';
    return dimensions ? type.slice(0, type.length - innerDimensions.length) + dimensions + innerDimensions : type;
}

export function hlslStructIdentity(file: string, namespace: string, start: number) {
    return structPrefix + file + '\0' + namespace + '\0' + start;
}

export function isHlslStructIdentity(type: string) {
    return type.startsWith(structPrefix);
}

export function isCanonicalHlslType(type: string, halfType?: HlslHalfType) {
    const base = type.replace(arraySuffix, '');
    return numeric.test(base) || halfType === 'half' && bareHalf.test(base) || isHlslStructIdentity(base);
}

interface Declaration {
    name: string;
    namespace: string;
    conditional: boolean;
    nominal?: string;
    target?: string;
}

/** Declaration-order type lookup for one preprocessed program. */
export class HlslTypeBindings {
    private readonly bindings = new Map<string, {type?: string}>();

    constructor(private readonly macros: ReadonlySet<string>, private readonly halfType?: HlslHalfType) {}

    lookup(namespace: string, name: string) {
        const split = name.lastIndexOf('::');
        const qualifier = split < 0 ? undefined : split === 0 ? '::' : name.slice(0, split);
        const leaf = split < 0 ? name : name.slice(split + 2);
        for (const scope of hlslNamespacePaths(namespace, qualifier)) {
            const binding = this.bindings.get(joinHlslNamespace(scope, leaf));
            if (binding) return binding;
        }
    }

    resolve(namespace: string, spelling: string) {
        return canonicalHlslType(spelling, this.macros, name => this.lookup(namespace, name), this.halfType);
    }

    declare({name, namespace, conditional, nominal, target}: Declaration) {
        const key = joinHlslNamespace(namespace, name);
        const previous = this.bindings.get(key);
        const type = conditional || key.split('::').some(component => this.macros.has(component)) ? undefined :
            nominal ?? (target === undefined ? undefined : this.resolve(namespace, target));
        this.bindings.set(key, {type: previous && previous.type !== type ? undefined : type});
    }
}
