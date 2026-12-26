const uint32 = 0xffffffff;
const maxSteps = 512;

type DebugStage = 'vertex' | 'pixel';
type RecordValue = Record<string, unknown>;
type DebugValue = number | string;

export type RenderDocDebugRequest = {
    eventId: number;
    maxSteps?: number;
} & (
    {stage: 'vertex'; selection: {element: number; instance?: number; view?: number}} |
    {stage: 'pixel'; selection: {
        resourceId: string; mip: number; slice: number; x: number; y: number;
        sample?: number; primitive?: number; view?: 0;
    }}
);

export interface RenderDocDebugSource {
    file: string;
    line: number;
    column?: number;
    endLine?: number;
    endColumn?: number;
    text?: string;
}

export interface RenderDocDebugVariable {
    name: string;
    type: string;
    rows: number;
    columns: number;
    values?: DebugValue[];
    members?: RenderDocDebugVariable[];
}

export interface RenderDocDebugChange {
    before?: RenderDocDebugVariable;
    after?: RenderDocDebugVariable;
}

export interface RenderDocDebugStep {
    step: number;
    instruction: number;
    callstack: string[];
    changes: RenderDocDebugChange[];
    changesTruncated?: true;
    disassemblyLine?: number;
    source?: RenderDocDebugSource;
}

export interface RenderDocDebugTrace {
    eventId: number;
    stage: DebugStage;
    steps: RenderDocDebugStep[];
    inputs: RenderDocDebugVariable[];
    complete: boolean;
    truncated: boolean;
    sourceMapping: boolean;
    reason?: string;
}

function invalid(field: string): never {
    throw new Error('Invalid RenderDoc shader debug data: ' + field + '.');
}

function object(value: unknown, field: string, required: readonly string[], optional: readonly string[] = []): RecordValue {
    if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype ||
        !required.every(key => Object.hasOwn(value, key)) ||
        Object.keys(value).some(key => !required.includes(key) && !optional.includes(key)))
        return invalid(field);
    return value as RecordValue;
}

function integer(value: unknown, field: string, min = 0, max = uint32): number {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max)
        return invalid(field);
    return value;
}

function text(value: unknown, field: string, max: number, allowEmpty = false): string {
    if (typeof value !== 'string' || (!allowEmpty && !value.length) || value.length > 2 * max ||
        [...value].length > max || /[\u0000-\u001f\u007f-\u009f]/.test(value)) return invalid(field);
    return value;
}

function array(value: unknown, field: string, max: number, min = 0): unknown[] {
    if (!Array.isArray(value) || value.length > max || value.length < min) return invalid(field);
    return value;
}

function optionalInteger(data: RecordValue, key: string, field: string, min = 0, max = uint32): number | undefined {
    return Object.hasOwn(data, key) ? integer(data[key], field, min, max) : undefined;
}

function validateRequest(request: RenderDocDebugRequest): number {
    object(request, 'request', ['eventId', 'stage', 'selection'], ['maxSteps']);
    integer(request.eventId, 'request.eventId', 1);
    if (request.stage === 'vertex') {
        const selection = object(request.selection, 'request.selection', ['element'], ['instance', 'view']);
        integer(selection.element, 'request.selection.element');
        optionalInteger(selection, 'instance', 'request.selection.instance');
        optionalInteger(selection, 'view', 'request.selection.view');
    } else if (request.stage === 'pixel') {
        const selection = object(request.selection, 'request.selection', ['resourceId', 'mip', 'slice', 'x', 'y'],
            ['sample', 'primitive', 'view']);
        text(selection.resourceId, 'request.selection.resourceId', 256);
        integer(selection.mip, 'request.selection.mip', 0, 31);
        for (const name of ['slice', 'x', 'y']) integer(selection[name], 'request.selection.' + name);
        for (const name of ['sample', 'primitive']) optionalInteger(selection, name, 'request.selection.' + name);
        optionalInteger(selection, 'view', 'request.selection.view', 0, 0);
    } else {
        return invalid('request.stage');
    }
    return optionalInteger(request, 'maxSteps', 'request.maxSteps', 1, maxSteps) ?? 128;
}

const integerRanges: Record<string, readonly [number, number]> = {
    SInt: [-0x80000000, 0x7fffffff], UInt: [0, uint32], Bool: [0, uint32],
    SShort: [-0x8000, 0x7fff], UShort: [0, 0xffff],
    SByte: [-0x80, 0x7f], UByte: [0, 0xff],
};

function debugValue(value: unknown, type: string): DebugValue {
    if (type === 'Float' || type === 'Double' || type === 'Half') {
        if ((typeof value === 'number' && Number.isFinite(value)) || value === 'nan' || value === 'inf' || value === '-inf')
            return value;
    } else if (Object.hasOwn(integerRanges, type)) {
        const [min, max] = integerRanges[type];
        return integer(value, 'variable.value', min, max);
    } else if (type === 'SLong' || type === 'ULong') {
        const signed = type === 'SLong';
        if (typeof value === 'number')
            return integer(value, 'variable.value', signed ? Number.MIN_SAFE_INTEGER : 0, Number.MAX_SAFE_INTEGER);
        if (typeof value === 'string' && /^-?[1-9]\d{0,19}$/.test(value)) {
            const exact = BigInt(value);
            const min = signed ? -(1n << 63n) : 0n;
            const max = (1n << (signed ? 63n : 64n)) - 1n;
            if (exact >= min && exact <= max &&
                (exact < BigInt(Number.MIN_SAFE_INTEGER) || exact > BigInt(Number.MAX_SAFE_INTEGER))) return value;
        }
    }
    return invalid('variable.value');
}

function variable(value: unknown, depth = 0): RenderDocDebugVariable {
    const data = object(value, 'variable', ['name', 'type', 'rows', 'columns'], depth < 2 ? ['values', 'members'] : ['values']);
    const result: RenderDocDebugVariable = {
        name: text(data.name, 'variable.name', 128),
        type: text(data.type, 'variable.type', 64),
        rows: integer(data.rows, 'variable.rows'),
        columns: integer(data.columns, 'variable.columns'),
    };
    if (Object.hasOwn(data, 'values')) {
        const channels = Math.min(16, result.rows * result.columns);
        result.values = Array.from(array(data.values, 'variable.values', channels, 1), item => debugValue(item, result.type));
    }
    if (Object.hasOwn(data, 'members'))
        result.members = Array.from(array(data.members, 'variable.members', 3, 1), item => variable(item, depth + 1));
    return result;
}

function change(value: unknown): RenderDocDebugChange {
    const data = object(value, 'change', [], ['before', 'after']);
    const result: RenderDocDebugChange = {};
    if (Object.hasOwn(data, 'before')) result.before = variable(data.before);
    if (Object.hasOwn(data, 'after')) result.after = variable(data.after);
    if (!result.before && !result.after) return invalid('change without values');
    return result;
}

function source(value: unknown): RenderDocDebugSource {
    const data = object(value, 'step.source', ['file', 'line'], ['column', 'endLine', 'endColumn', 'text']);
    const result: RenderDocDebugSource = {file: text(data.file, 'source.file', 1024), line: integer(data.line, 'source.line', 1)};
    const column = optionalInteger(data, 'column', 'source.column', 1);
    const endLine = optionalInteger(data, 'endLine', 'source.endLine', result.line);
    const endColumn = optionalInteger(data, 'endColumn', 'source.endColumn',
        (endLine ?? result.line) === result.line ? column ?? 1 : 1);
    if (column !== undefined) result.column = column;
    if (endLine !== undefined) result.endLine = endLine;
    if (endColumn !== undefined) result.endColumn = endColumn;
    if (Object.hasOwn(data, 'text')) result.text = text(data.text, 'source.text', 350, true);
    return result;
}

function step(value: unknown): RenderDocDebugStep {
    const data = object(value, 'step', ['step', 'instruction', 'callstack', 'changes'],
        ['changesTruncated', 'disassemblyLine', 'source']);
    const result: RenderDocDebugStep = {
        step: integer(data.step, 'step.step'),
        instruction: integer(data.instruction, 'step.instruction'),
        callstack: Array.from(array(data.callstack, 'step.callstack', 12), name => text(name, 'step.callstack name', 128, true)),
        changes: Array.from(array(data.changes, 'step.changes', 16), change),
    };
    if (Object.hasOwn(data, 'changesTruncated')) {
        if (data.changesTruncated !== true) return invalid('step.changesTruncated');
        result.changesTruncated = true;
    }
    const line = optionalInteger(data, 'disassemblyLine', 'step.disassemblyLine', 1);
    if (line !== undefined) result.disassemblyLine = line;
    if (Object.hasOwn(data, 'source')) result.source = source(data.source);
    return result;
}

export function readDebugTrace(value: unknown, request: RenderDocDebugRequest): RenderDocDebugTrace {
    const limit = validateRequest(request);
    const data = object(value, 'trace', ['eventId', 'stage', 'steps', 'inputs', 'complete', 'truncated', 'sourceMapping'], ['reason']);
    if (data.eventId !== request.eventId) return invalid('trace.eventId');
    if (data.stage !== request.stage) return invalid('trace.stage');
    if (typeof data.complete !== 'boolean' || data.truncated !== !data.complete) return invalid('trace completion flags');

    const steps = Array.from(array(data.steps, 'trace.steps', limit, 1), step);
    if (steps.some((entry, i) => i > 0 && entry.step <= steps[i - 1].step)) return invalid('trace.steps order');
    const sourceMapping = steps.some(entry => entry.source !== undefined);
    if (data.sourceMapping !== sourceMapping || Object.hasOwn(data, 'reason') === sourceMapping)
        return invalid('trace.sourceMapping or reason');

    const inputs = Array.from(array(data.inputs, 'trace.inputs', 32), item => variable(item));
    const result: RenderDocDebugTrace = {
        eventId: request.eventId, stage: request.stage, steps, inputs,
        complete: data.complete, truncated: !data.complete, sourceMapping,
    };
    if (!sourceMapping) result.reason = text(data.reason, 'trace.reason', 512);

    // The wire is already bounded by the transport. Independently bound the
    // materialized model, with headroom for Python/JS JSON representation differences.
    if (Buffer.byteLength(JSON.stringify(inputs), 'utf8') > 32 * 1024 ||
        Buffer.byteLength(JSON.stringify(result), 'utf8') > 256 * 1024) return invalid('trace size');
    return result;
}
