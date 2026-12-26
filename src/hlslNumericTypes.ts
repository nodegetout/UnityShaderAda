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
