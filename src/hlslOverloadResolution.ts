import {hlslNumericShape} from './hlslNumericTypes';
import {isHlslStructIdentity} from './hlslTypeBindings';

interface Parameter {
    type: string;
    hasDefault: boolean;
    qualifier?: 'in' | 'out' | 'inout';
}

interface Overload {parameters: readonly Parameter[]}

const arithmeticType = /^(int|uint|float)(?:[1-4](?:x[1-4])?)?$/;
const minimumFloat = /^min16float(?:[2-4](?:x[2-4])?)?$/;
type Rank = number | 'unknown' | 'incompatible';

export function canHlslWriteBack(storage: string | undefined, parameter: string | undefined): boolean {
    if (storage === undefined || parameter === undefined) return false;
    if (storage === parameter) return true;
    const from = arithmeticType.test(parameter) && hlslNumericShape(parameter);
    const to = arithmeticType.test(storage) && hlslNumericShape(storage);
    return Boolean(from && to && from.kind === to.kind && from.rows === to.rows && from.columns === to.columns);
}

function conversion(type: string | undefined, target: Parameter, storage?: string): Rank {
    if (type === undefined) return 'unknown';
    if (type === target.type) return 0;
    if (type === 'half' && target.qualifier !== 'out' && target.qualifier !== 'inout') {
        if (target.type === 'float') return 1;
        if (target.type === 'min16float') return 2;
    }
    const array = /^((?:bool|int|uint|float|double)(?:[2-4](?:x[2-4])?)?)((?:\[\d+\])+)$/.exec(type);
    if (array && target.type.startsWith(array[1] + '[')) return 'incompatible';
    const fromBase = arithmeticType.exec(type)?.[1];
    const toBase = arithmeticType.exec(target.type)?.[1];
    const from = fromBase && hlslNumericShape(type);
    const to = toBase && hlslNumericShape(target.type);
    if (!from || !to) return 'unknown';
    if (target.qualifier === 'out' || target.qualifier === 'inout') {
        if (storage !== type) return 'unknown';
        if (!canHlslWriteBack(storage, target.type)) return 'incompatible';
        return fromBase === 'float' || toBase === 'float' ? 2 : 1;
    }
    const fromScalar = from.kind === 'scalar';
    const toScalar = to.kind === 'scalar';
    const sameBase = fromBase === toBase;
    const baseRank = sameBase ? 0 : fromBase === 'float' || toBase === 'float' ? 2 : 1;
    if (from.kind === to.kind && from.rows === to.rows && from.columns === to.columns) return baseRank;
    if (fromScalar) return to.kind === 'vector' || sameBase ? 1 + baseRank : 'unknown';
    if (toScalar && from.kind === 'vector') return 3 + baseRank;
    if (from.kind !== to.kind) return 'unknown';
    if (to.rows > from.rows || to.columns > from.columns) return 'incompatible';
    return from.kind === 'vector' || sameBase ? 3 + baseRank : 'unknown';
}

function exactPrecedesUnknown(actual: string | undefined, target: string) {
    if (actual === undefined) return false;
    // Unity prefers an exact numeric or struct argument to an overload in the other category.
    // Conversions between different struct declarations still need structural evidence.
    if (actual === 'half' && /^(?:float|min16float)$/.test(target)) return true;
    if (minimumFloat.test(actual) && arithmeticType.test(target) ||
        arithmeticType.test(actual) && minimumFloat.test(target)) return true;
    return arithmeticType.test(actual) && (arithmeticType.test(target) || isHlslStructIdentity(target)) ||
        isHlslStructIdentity(actual) && arithmeticType.test(target);
}

/** Preserve incomparable overloads. A better conversion on one argument cannot outweigh a worse one on another. */
export function rankHlslOverloads<T extends Overload>(candidates: readonly T[], types: readonly (string | undefined)[],
    partial = false, writable?: readonly (string | undefined)[], vectorTemporaries?: readonly boolean[]) {
    const matchingArity = candidates.flatMap(candidate => {
        if (candidate.parameters.length < types.length || !partial &&
            candidate.parameters.slice(types.length).some(parameter => !parameter.hasDefault)) return [];
        // Unity prunes an out candidate for a vector constructor temporary.
        const ranks = types.map((type, index) => vectorTemporaries?.[index] && candidate.parameters[index].qualifier === 'out'
            ? 'incompatible' as const : conversion(type, candidate.parameters[index], writable?.[index]));
        return [{candidate, ranks}];
    });
    const viable = matchingArity.filter(({ranks}) => !ranks.includes('incompatible'));
    const best = viable.filter(({candidate, ranks}) => !viable.some(other => {
        let better = false;
        for (const [index, rank] of ranks.entries()) {
            const alternative = other.ranks[index];
            const target = candidate.parameters[index];
            const output = target.qualifier === 'out' || target.qualifier === 'inout';
            if (rank === 'unknown' && alternative === 0 && exactPrecedesUnknown(types[index], target.type) &&
                (!output || writable?.[index] === types[index])) {
                better = true;
                continue;
            }
            if (typeof rank !== 'number' || typeof alternative !== 'number' || alternative > rank) return false;
            better ||= alternative < rank;
        }
        return better;
    }));
    const failures = !best.length && matchingArity.length ? types.flatMap((_, index) =>
        matchingArity.every(({ranks}) => ranks[index] === 'incompatible') ? [index] : []) : [];
    return {matches: best.map(({candidate}) => candidate),
        ambiguous: best.length > 1 && best.every(({ranks}) => ranks.every(rank => typeof rank === 'number')),
        badArgument: failures.length === 1 ? failures[0] : undefined,
        reason: best.length ? undefined : matchingArity.length ? 'conversion' as const : 'arity' as const};
}

export function bestHlslOverloads<T extends Overload>(candidates: readonly T[], types: readonly (string | undefined)[],
    partial = false, writable?: readonly (string | undefined)[]): T[] {
    return rankHlslOverloads(candidates, types, partial, writable).matches;
}
