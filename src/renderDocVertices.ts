const uint32 = 0xffffffff;
const maxRows = 128;
const requestFields = ['eventId', 'instance', 'view', 'offset', 'limit'] as const;
const pageFields = ['eventId', 'instance', 'view', 'stage', 'indexed', 'offset', 'total', 'nextOffset', 'rows'] as const;
const rowFields = ['element', 'vertex', 'index', 'position'] as const;

export type RenderDocVertexRequest = {
    eventId: number;
    instance: number;
    view: number;
    offset: number;
    limit: number;
};

export interface RenderDocVertexRow {
    element: number;
    vertex: number;
    index: number | null;
    position: [number, number, number, number];
}

export interface RenderDocVertexPage {
    eventId: number;
    instance: number;
    view: number;
    stage: 'vs-out';
    indexed: boolean;
    offset: number;
    total: number;
    nextOffset: number | null;
    rows: RenderDocVertexRow[];
}

function invalid(field: string): never {
    throw new Error('Invalid RenderDoc vertex replay data: ' + field + '.');
}

function object(value: unknown, fields: readonly string[], field: string): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Object.getPrototypeOf(value) !== Object.prototype
        || Object.keys(value).length !== fields.length || !fields.every(key => Object.hasOwn(value, key)))
        return invalid(field);
    return value as Record<string, unknown>;
}

function integer(value: unknown, field: string, min = 0, max = uint32): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) return invalid(field);
    return value;
}

function position(value: unknown): RenderDocVertexRow['position'] {
    if (!Array.isArray(value) || value.length !== 4) return invalid('row.position');
    const [x, y, z, w] = value;
    if (![x, y, z, w].every(part => typeof part === 'number' && Number.isFinite(part))) return invalid('row.position');
    return [x, y, z, w];
}

export function readVertexPage(value: unknown, request: RenderDocVertexRequest): RenderDocVertexPage {
    object(request, requestFields, 'request');
    const eventId = integer(request.eventId, 'request.eventId', 1);
    const instance = integer(request.instance, 'request.instance');
    const view = integer(request.view, 'request.view');
    const offset = integer(request.offset, 'request.offset');
    const limit = integer(request.limit, 'request.limit', 1, maxRows);

    const data = object(value, pageFields, 'page');
    for (const [field, expected] of Object.entries({eventId, instance, view, offset})) {
        if (data[field] !== expected) return invalid('page.' + field);
    }
    if (data.stage !== 'vs-out') return invalid('page.stage');
    if (typeof data.indexed !== 'boolean') return invalid('page.indexed');
    const indexed = data.indexed;
    const total = integer(data.total, 'page.total', Math.max(1, offset));
    const end = Math.min(offset + limit, total);
    const nextOffset = end < total ? end : null;
    if (data.nextOffset !== nextOffset) return invalid('page.nextOffset');
    if (!Array.isArray(data.rows) || data.rows.length !== end - offset) return invalid('page.rows length');

    let baseVertex: number | undefined;
    const positionsByVertex = new Map<number, RenderDocVertexRow['position']>();
    const rows = Array.from(data.rows, (row, rowIndex) => {
        const item = object(row, rowFields, 'row');
        const element = offset + rowIndex;
        if (item.element !== element) return invalid('row.element');
        const vertex = integer(item.vertex, 'row.vertex');
        let index: number | null = null;
        if (indexed) {
            index = integer(item.index, 'row.index');
            // RenderDoc uses one signed 32-bit base vertex for the page.
            const currentBase = integer(vertex - index, 'row.baseVertex', -0x80000000, 0x7fffffff);
            baseVertex ??= currentBase;
            if (currentBase !== baseVertex) return invalid('row.baseVertex mismatch');
        } else if (item.index !== null || vertex !== element) {
            return invalid('row non-indexed addressing');
        }

        const coordinates = position(item.position);
        const prior = positionsByVertex.get(vertex);
        if (prior && !coordinates.every((channel, n) => channel === prior[n])) return invalid('row.position mismatch');
        positionsByVertex.set(vertex, coordinates);
        return {element, vertex, index, position: coordinates};
    });
    return {eventId, instance, view, stage: 'vs-out', indexed, offset, total, nextOffset, rows};
}
