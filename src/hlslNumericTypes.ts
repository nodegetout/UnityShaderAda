export interface HlslNumericShape {
    kind: 'scalar' | 'vector' | 'matrix';
    rows: number;
    columns: number;
}

const scalar = '(?:bool|int|uint|dword|float|half|fixed|double|min16float|min10float|min16int|min12int|min16uint|float16_t|int16_t|uint16_t|int64_t|uint64_t)';
const shorthand = new RegExp('^' + scalar + '(?:([1-4])(?:x([1-4]))?)?$');
const vector = new RegExp('^vector<' + scalar + '(?:,([1-4]))?>$');
const matrix = new RegExp('^matrix<' + scalar + '(?:,([1-4])(?:,([1-4]))?)?>$');

export function hlslNumericShape(type: string): HlslNumericShape | undefined {
    const direct = shorthand.exec(type);
    if (direct) return direct[2] ? {kind: 'matrix', rows: Number(direct[1]), columns: Number(direct[2])} :
        direct[1] ? {kind: 'vector', rows: 1, columns: Number(direct[1])} : {kind: 'scalar', rows: 1, columns: 1};
    const vectorType = vector.exec(type);
    if (vectorType || type === 'vector') return {kind: 'vector', rows: 1, columns: Number(vectorType?.[1] ?? 4)};
    const matrixType = matrix.exec(type);
    if (matrixType || type === 'matrix') return {kind: 'matrix', rows: Number(matrixType?.[1] ?? 4), columns: Number(matrixType?.[2] ?? 4)};
}

export function hlslNumericLiteral(text: string): boolean {
    return /^(?:true|false|[+-]?\s*(?:0[xX][0-9a-fA-F]+[uUlL]*|0[bB][01]+[uUlL]*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[uUlLhHfF]*))$/.test(text);
}

export function hlslSwizzle(shape: HlslNumericShape, member: string): number[] | string {
    if (shape.kind === 'matrix') {
        const parts = [...member.matchAll(/_(m?)(\d)(\d)/g)];
        if (!parts.length || parts.map(part => part[0]).join('') !== member)
            return 'Use _m00 or _11 notation to select matrix components.';
        if (parts.length > 4) return 'Select at most four components.';
        const zeroBased = parts[0][1] === 'm';
        if (!parts.every(part => (part[1] === 'm') === zeroBased))
            return 'Use one matrix component naming convention throughout.';
        const bias = zeroBased ? 0 : 1;
        const coordinates = parts.map(([, , row, column]) => [Number(row) - bias, Number(column) - bias]);
        if (coordinates.some(([row, column]) => row < 0 || row >= shape.rows || column < 0 || column >= shape.columns))
            return `A component is outside this ${shape.rows} × ${shape.columns} matrix.`;
        return coordinates.map(([row, column]) => row * shape.columns + column);
    }
    if (!/^[xyzwrgba]+$/.test(member)) return 'Use xyzw or rgba to select components.';
    if (member.length > 4) return 'Select at most four components.';
    const names = /^[xyzw]/.test(member) ? 'xyzw' : 'rgba';
    const lanes = [...member].map(name => names.indexOf(name));
    if (lanes.includes(-1)) return 'Use one component naming convention throughout.';
    if (lanes.some(lane => lane >= shape.columns))
        return shape.kind === 'scalar' ? 'A scalar only has an x or r component.' :
            `A component is outside this ${shape.columns}-component vector.`;
    return lanes;
}

export function hlslSwizzleCompletions(type: string, prefix: string) {
    const shape = hlslNumericShape(type);
    if (!shape) return [];
    if (shape.kind === 'matrix') {
        const selectors: string[] = [];
        for (let row = 0; row < shape.rows; row++) for (let column = 0; column < shape.columns; column++)
            selectors.push(`_m${row}${column}`, `_${row + 1}${column + 1}`);
        return selectors.filter(selector => selector.startsWith(prefix));
    }
    return ['xyzw', 'rgba'].flatMap(components => {
        const available = components.slice(0, shape.columns);
        if ([...prefix].some(component => !available.includes(component))) return [];
        const longer = prefix.length < 4 ? [...available].map(component => prefix + component) : [];
        return prefix ? [prefix, ...longer] : longer;
    });
}
