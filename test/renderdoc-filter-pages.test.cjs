const assert = require('node:assert/strict');
const {test} = require('node:test');
const {RenderDocFilterPages, renderDocActionFilter} = require('../out/renderDocFrame');

function action(eventId, parentEventId = null, depth = 0) {
    return {eventId, actionId: eventId, parentEventId, depth, name: 'Fixture',
        flags: depth ? 'Drawcall' : 'PushMarker', indexCount: 3, instanceCount: 1};
}

test('normalizes a bounded Unicode action filter and keeps numeric queries as text', () => {
    const filter = query => renderDocActionFilter({query, drawsOnly: false});
    assert.deepEqual(filter('\u2003  000123  \u00a0'), {query: '000123', drawsOnly: false});
    assert.equal(filter('   ').query, '');
    assert.equal(filter('🧪'.repeat(256)).query.length, 512);
    assert.equal(filter('\uFEFF').query, '\uFEFF');
    for (const query of ['x'.repeat(257), '🧪'.repeat(257), ' '.repeat(257), '\tmatch', 'match\u0085', 'a\0b', null, 123]) {
        assert.throws(() => filter(query), /filter.query/);
    }
    assert.throws(() => renderDocActionFilter({query: '', drawsOnly: 'yes'}), /filter.drawsOnly/);
});

test('preserves ancestors across filtered pages and rejects malformed pages without advancing', () => {
    const pages = new RenderDocFilterPages(10, {query: ' 42 ', drawsOnly: true});
    const first = {...pages.filter, actions: [action(1), action(7, 1, 1)], total: 3, matchCount: 1, nextOffset: 2};
    const last = {...first, actions: [action(42, 7, 2)], nextOffset: null};
    assert.deepEqual([pages.total, pages.matchCount, pages.nextOffset, pages.rows], [undefined, undefined, 0, []]);
    for (const page of [
        {...first, total: 11},
        {...first, matchCount: 0},
        {...first, matchCount: 4},
        {...first, matchCount: 1.5},
        {...first, query: ' 42 '},
        {...first, drawsOnly: false},
        {...first, extra: true},
        {...first, nextOffset: 1},
        {...first, actions: [action(7, 1, 1), action(1)]},
    ]) assert.throws(() => pages.append(page, 2), /Invalid RenderDoc/);
    assert.deepEqual([pages.total, pages.matchCount, pages.nextOffset, pages.rows], [undefined, undefined, 0, []]);

    assert.deepEqual(pages.append(first, 2), first);
    for (const page of [
        {...last, total: 4},
        {...last, matchCount: 2},
        {...last, actions: [action(42, 1, 2)]},
        {...last, actions: [action(7, 7, 2)]},
        {...last, nextOffset: 3},
    ]) assert.throws(() => pages.append(page, 2), /Invalid RenderDoc/);
    assert.deepEqual([pages.total, pages.matchCount, pages.nextOffset, pages.rows.map(row => row.eventId)], [3, 1, 2, [1, 7]]);
    assert.deepEqual(pages.append(last, 2), last);
    assert.deepEqual(pages.rows.map(row => [row.eventId, row.parentEventId]), [[1, null], [7, 1], [42, 7]]);
    assert.equal(pages.nextOffset, null);
    assert.throws(() => pages.append(last, 2), /end of the action tree/);
});

test('accepts an empty filtered result with zero direct matches', () => {
    const pages = new RenderDocFilterPages(10, {query: 'absent', drawsOnly: false});
    const empty = {...pages.filter, actions: [], total: 0, matchCount: 0, nextOffset: null};
    assert.throws(() => pages.append({...empty, matchCount: 1}), /matchCount/);
    assert.deepEqual(pages.append(empty), empty);
    assert.deepEqual([pages.total, pages.matchCount, pages.nextOffset, pages.rows], [0, 0, null, []]);
});
