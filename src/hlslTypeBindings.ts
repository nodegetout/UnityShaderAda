import {hlslNamespacePaths, joinHlslNamespace} from './hlslNamespaces';

const numeric = /^(?:bool|int|uint|float|double)(?:[2-4](?:x[2-4])?)?$/;
const scalar = /^(?:bool|int|uint|float|double)$/;
const namePath = /^(?:::)?[A-Za-z_]\w*(?:::[A-Za-z_]\w*)*$/;
const arraySuffix = /(?:\[[1-9]\d*\])+$/;
const structPrefix = '\0struct\0';

export type HlslTypeLookup = (name: string) => {type?: string} | undefined;

export function canonicalHlslType(spelling: string, macros: ReadonlySet<string>, lookup: HlslTypeLookup): string | undefined {
    if ((spelling.match(/[A-Za-z_]\w*/g) ?? []).some(name => macros.has(name))) return;
    const dimensions = arraySuffix.exec(spelling)?.[0] ?? '';
    const base = dimensions ? spelling.slice(0, -dimensions.length) : spelling;
    if (numeric.test(base)) return base + dimensions;
    const vector = /^vector<([^,]+),([2-4])>$/.exec(base);
    const matrix = /^matrix<([^,]+),([2-4]),([2-4])>$/.exec(base);
    const generic = vector ?? matrix;
    if (generic) {
        const element = canonicalHlslType(generic[1], macros, lookup);
        if (!element || !scalar.test(element)) return;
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

export function isCanonicalHlslType(type: string) {
    const base = type.replace(arraySuffix, '');
    return numeric.test(base) || isHlslStructIdentity(base);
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

    constructor(private readonly macros: ReadonlySet<string>) {}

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
        return canonicalHlslType(spelling, this.macros, name => this.lookup(namespace, name));
    }

    declare({name, namespace, conditional, nominal, target}: Declaration) {
        const key = joinHlslNamespace(namespace, name);
        const previous = this.bindings.get(key);
        const type = conditional || key.split('::').some(component => this.macros.has(component)) ? undefined :
            nominal ?? (target === undefined ? undefined : this.resolve(namespace, target));
        this.bindings.set(key, {type: previous && previous.type !== type ? undefined : type});
    }
}
