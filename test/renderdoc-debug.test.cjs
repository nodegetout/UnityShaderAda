const assert = require('node:assert/strict');
const {test} = require('node:test');
const {readDebugTrace} = require('../out/renderDocDebug');

const request = {eventId: 7, stage: 'vertex', selection: {element: 1, instance: 2}, maxSteps: 2};
const register = (type, values) => ({name: 'tint', type, rows: 1, columns: 4, values});
const step = (id, instruction, extras = {}) => ({step: id, instruction, callstack: ['main'], changes: [], ...extras});
const trace = {
    eventId: 7, stage: 'vertex', steps: [step(3, 17, {
        disassemblyLine: 15,
        source: {file: 'Assets/🌈.hlsl', line: 10, column: 2, endLine: 10, endColumn: 9, text: 'return tint;'},
        changes: [
            {before: register('Float', [0.25, 'nan', 'inf', '-inf']), after: register('UInt', [7, 0xffffffff])},
            {after: register('SLong', ['-9223372036854775808', '9223372036854775807', 1])},
        ],
    }), step(5, 17)],
    inputs: [{name: 'inputData', type: 'Struct', rows: 0, columns: 0,
        members: [register('ULong', ['18446744073709551615', 0])]}],
    complete: false, truncated: true, sourceMapping: true,
};

test('reads scoped shader debug traces and rejects malformed wire state, unsafe variables and bounds', () => {
    const parsed = readDebugTrace(trace, request);
    assert.deepEqual(parsed, trace);
    assert.notEqual(parsed.steps[0].changes, trace.steps[0].changes);
    const noSource = {
        ...trace, stage: 'pixel', steps: [step(0, 0xffffffff)], complete: true, truncated: false,
        sourceMapping: false, reason: 'No source data',
    };
    assert.deepEqual(readDebugTrace(noSource, {
        eventId: 7, stage: 'pixel', selection: {resourceId: 'ResourceId::9', mip: 0, slice: 1, x: 20, y: 8, view: 0},
    }), noSource);

    for (const [candidate, field] of [
        [{...trace, eventId: 8}, 'eventId'],
        [{...trace, stage: 'pixel'}, 'stage'],
        [{...trace, complete: true}, 'completion'],
        [{...trace, reason: 'unexpected'}, 'sourceMapping'],
        [{...trace, sourceMapping: false}, 'sourceMapping'],
        [{...trace, steps: []}, 'steps'],
        [{...trace, steps: [...trace.steps, step(7, 12)]}, 'steps'],
        [{...trace, steps: [trace.steps[0], step(3, 20)]}, 'order'],
        [{...trace, steps: [step(0, 0x100000000)]}, 'instruction'],
        [{...trace, steps: [step(0, 0, {callstack: Array(13).fill('main')})]}, 'callstack'],
        [{...trace, steps: [step(0, 0, {changes: [{}]})]}, 'change'],
        [{...trace, steps: [step(0, 0, {changesTruncated: false})]}, 'changesTruncated'],
        [{...trace, steps: [step(0, 0, {disassemblyLine: 0})]}, 'disassemblyLine'],
        [{...trace, steps: [step(0, 0, {source: {file: 'a', line: 10, endLine: 9}})]}, 'endLine'],
        [{...trace, steps: [step(0, 0, {source: {file: 'a', line: 10, column: 4, endColumn: 3}})]}, 'endColumn'],
        [{...trace, steps: [step(0, 0, {source: {file: 'inject\npath', line: 1}})]}, 'source.file'],
        [{...trace, steps: [step(0, 0, {source: {file: 'a', line: 1, text: '🌈'.repeat(351)}})]}, 'source.text'],
        [{...trace, inputs: Array(33).fill(register('Float', [0]))}, 'trace.inputs'],
        [{...trace, extra: 1}, 'trace'],
    ]) assert.throws(() => readDebugTrace(candidate, request), new RegExp(field));

    for (const candidate of [
        register('Float', [Infinity]), register('Float', ['Infinity']),
        register('SLong', [Number.MAX_SAFE_INTEGER + 1]), register('SLong', ['9223372036854775808']),
        register('ULong', ['18446744073709551616']), register('ULong', ['-18446744073709551615']),
        register('SInt', [0xffffffff]), register('UInt', [-1]), register('SByte', [128]),
        register('Unknown', [0]), register('Float', [1, 2, 3, 4, 5]), register('Float', Array(2)),
        {...register('Float', [1]), name: '\tunsafe'},
    ]) assert.throws(() => readDebugTrace({...trace, inputs: [candidate]}, request), /variable/);

    const leaf = register('Float', [1]);
    const nested = {name: 'nested', type: 'Struct', rows: 0, columns: 0};
    assert.throws(() => readDebugTrace({...trace, inputs: [{...nested, members: [{...nested,
        members: [{...nested, members: [leaf]}]}]}]}, request), /variable/);
    const longLeaf = {...leaf, name: '🌈'.repeat(128)};
    const large = {...nested, members: Array(3).fill({...nested, members: Array(3).fill(longLeaf)})};
    assert.throws(() => readDebugTrace({...trace, inputs: Array(32).fill(large)}, request), /trace size/);

    assert.throws(() => readDebugTrace(trace, {...request, maxSteps: 513}), /maxSteps/);
    assert.throws(() => readDebugTrace(trace, {...request, eventId: 0}), /eventId/);
    assert.throws(() => readDebugTrace(trace, {...request, selection: {element: -1}}), /element/);
    assert.throws(() => readDebugTrace(noSource, {
        eventId: 7, stage: 'pixel', selection: {resourceId: 'R', mip: 1, slice: 0, x: 0, y: 0, view: 1},
    }), /selection.view/);
});
