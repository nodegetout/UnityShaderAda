const uint32 = 0xffffffff;
const requestFields = ['eventId', 'resourceId', 'mip', 'slice', 'x', 'y'] as const;
const responseFields = [...requestFields, 'sample', 'sampleCount', 'width', 'height', 'format', 'kind', 'values'];

export interface RenderDocPixelRequest {
    eventId: number;
    resourceId: string;
    mip: number;
    slice: number;
    x: number;
    y: number;
    sample?: number;
}

export interface RenderDocPixelDimensions {
    width: number;
    height: number;
}

type FloatValue = number | 'NaN' | 'Infinity' | '-Infinity';

export type RenderDocPixel = Required<RenderDocPixelRequest> & RenderDocPixelDimensions & {
    sampleCount: number;
    format: string;
} & (
    {kind: 'float'; values: FloatValue[]} |
    {kind: 'uint' | 'sint'; values: number[]}
);

function invalid(field: string): never {
    throw new Error('Invalid RenderDoc texture pixel data: ' + field + '.');
}

function object(value: unknown, fields: readonly string[], field: string): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Object.getPrototypeOf(value) !== Object.prototype ||
        Object.keys(value).length !== fields.length || !fields.every(key => Object.hasOwn(value, key))) return invalid(field);
    return value as Record<string, unknown>;
}

function integer(value: unknown, field: string, min = 0, max = uint32): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) return invalid(field);
    return value;
}

function label(value: unknown, field: string): string {
    if (typeof value !== 'string' || value.length === 0 || value.length > 512 || value.includes('\0') ||
        [...value].length > 256) return invalid(field);
    return value;
}

function floatValue(value: unknown): FloatValue {
    if ((typeof value === 'number' && Number.isFinite(value)) ||
        value === 'NaN' || value === 'Infinity' || value === '-Infinity') return value;
    return invalid('values');
}

export function readPixel(value: unknown, request: RenderDocPixelRequest, dimensions: RenderDocPixelDimensions): RenderDocPixel {
    const explicitSample = typeof request === 'object' && request !== null && Object.hasOwn(request, 'sample');
    object(request, explicitSample ? [...requestFields, 'sample'] : requestFields, 'request');
    const width = integer(dimensions.width, 'preview width', 1);
    const height = integer(dimensions.height, 'preview height', 1);
    const identity = {
        eventId: integer(request.eventId, 'request.eventId', 1),
        resourceId: label(request.resourceId, 'request.resourceId'),
        mip: integer(request.mip, 'request.mip', 0, 31),
        slice: integer(request.slice, 'request.slice', 0, 0x7fffffff),
        x: integer(request.x, 'request.x', 0, width - 1),
        y: integer(request.y, 'request.y', 0, height - 1),
        sample: integer(request.sample === undefined ? 0 : request.sample, 'request.sample', 0, 63),
        width,
        height,
    };

    const data = object(value, responseFields, 'response');
    for (const [field, expected] of Object.entries(identity)) {
        if (data[field] !== expected) return invalid(field);
    }

    const sampleCount = integer(data.sampleCount, 'sampleCount', identity.sample + 1, 64);
    const format = label(data.format, 'format');
    const common = {...identity, sampleCount, format};
    const {kind, values} = data;
    if (!Array.isArray(values) || values.length < 1 || values.length > 4) return invalid('values');
    if (kind === 'float') return {...common, kind, values: Array.from(values, floatValue)};
    if (kind === 'uint') return {...common, kind, values: Array.from(values, channel => integer(channel, 'values'))};
    if (kind === 'sint') {
        return {...common, kind, values: Array.from(values, channel => integer(channel, 'values', -0x80000000, 0x7fffffff))};
    }
    return invalid('kind');
}
