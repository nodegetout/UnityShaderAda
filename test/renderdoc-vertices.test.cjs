const assert = require('node:assert/strict');
const {test} = require('node:test');
const {readVertexPage} = require('../out/renderDocVertices');

test('accepts exact VSOut pages and rejects mismatched request, order, indexing and coordinates', () => {
    const request = {eventId: 7, instance: 1, view: 2, offset: 4, limit: 3};
    const indexed = {
        eventId: 7, instance: 1, view: 2, offset: 4, stage: 'vs-out', indexed: true, total: 8, nextOffset: 7,
        rows: [
            {element: 4, vertex: 2, index: 3, position: [2, -2, 0.5, 1]},
            {element: 5, vertex: 0, index: 1, position: [0, 0, 0, 1]},
            {element: 6, vertex: 2, index: 3, position: [2, -2, 0.5, 1]},
        ],
    };
    const parsed = readVertexPage(indexed, request);
    assert.deepEqual(parsed, indexed);
    assert.notEqual(parsed.rows[0].position, indexed.rows[0].position);
    const plainRequest = {...request, offset: 7};
    const plain = {
        ...indexed, offset: 7, indexed: false, nextOffset: null,
        rows: [{element: 7, vertex: 7, index: null, position: [1, -1, 1, 1]}],
    };
    assert.deepEqual(readVertexPage(plain, plainRequest), plain);
    assert.equal(readVertexPage({...plain, offset: 8, rows: []}, {...plainRequest, offset: 8}).nextOffset, null);

    for (const [update, field] of [
        [{eventId: 0}, 'eventId'],
        [{instance: -1}, 'instance'],
        [{view: 1.5}, 'view'],
        [{offset: 0x100000000}, 'offset'],
        [{limit: 129}, 'limit'],
        [{limit: 0}, 'limit'],
    ]) assert.throws(() => readVertexPage(indexed, {...request, ...update}), new RegExp('request.' + field));
    for (const [update, field] of [
        [{eventId: 8}, 'eventId'],
        [{instance: 0}, 'instance'],
        [{view: 0}, 'view'],
        [{offset: 5}, 'offset'],
        [{stage: 'vs-in'}, 'stage'],
        [{indexed: 1}, 'indexed'],
        [{total: 3}, 'total'],
        [{nextOffset: null}, 'nextOffset'],
        [{rows: indexed.rows.slice(0, 1)}, 'rows'],
    ]) assert.throws(() => readVertexPage({...indexed, ...update}, request), new RegExp('page.' + field));
    assert.throws(() => readVertexPage({...indexed, extra: true}, request), /page/);
    assert.throws(() => readVertexPage(undefined, request), /page/);
    assert.throws(() => readVertexPage({...indexed, rows: Array(3)}, request), /row/);
    assert.throws(() => readVertexPage({...indexed, rows: [...indexed.rows].reverse()}, request), /row.element/);
    for (const [update, field] of [
        [{index: null}, 'index'],
        [{index: 0xffffffff}, 'baseVertex'],
        [{vertex: -1}, 'vertex'],
        [{vertex: 1}, 'baseVertex mismatch'],
        [{position: [2, -2, 0.25, 1]}, 'position mismatch'],
        [{position: [1, 2, 3]}, 'position'],
        [{position: [1, 2, 3, Infinity]}, 'position'],
        [{position: [1, 2, 3, NaN]}, 'position'],
        [{position: [1, 2, 3, '4']}, 'position'],
    ]) {
        const rows = indexed.rows.map((row, index) => index === 2 ? {...row, ...update} : row);
        assert.throws(() => readVertexPage({...indexed, rows}, request), new RegExp('row.' + field));
    }
    const unindexedRows = [{...plain.rows[0], index: 7}];
    assert.throws(() => readVertexPage({...plain, rows: unindexedRows}, plainRequest), /non-indexed addressing/);
});
