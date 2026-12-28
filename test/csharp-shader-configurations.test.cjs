const assert = require('node:assert/strict');
const test = require('node:test');
const {mergeCsharpShaderConfigurations} = require('../out/csharpShaderProject');
const {encodeCsharpShaderName} = require('../out/csharpShaderNames');

const computed = {
    name: 'Example/Source',
    start: 50,
    end: 59,
    style: 'expression',
    expressionStart: 50,
    expressionEnd: 59,
};

function graph(uses, disabled = [], hash = 'shared', file = '/Project/Assets/Lookup.cs') {
    return {files: [{file, hash, uses, disabled}]};
}

test('merges identical Editor and Player occurrences and preserves disjoint conditional references', () => {
    const playerOnly = {...computed, start: 21, end: 33, expressionStart: 21, expressionEnd: 33};
    const result = mergeCsharpShaderConfigurations([
        graph([computed], [{start: 10, end: 40}]),
        graph([playerOnly, computed]),
        graph([], [{start: 10, end: 71}]),
        graph([], [], 'different', '/Project/Assets/Unrelated.cs'),
    ]);
    assert.deepEqual(result.files[0].uses,
        [{...playerOnly, renameBlocked: false}, {...computed, renameBlocked: false}]);
});

test('an active alternative binding, value, expression shape or generated use blocks the shared source span', () => {
    const alternatives = [
        [],
        [{...computed, name: 'Example/Other'}],
        [{...computed, end: 55, expressionEnd: 55}],
        [{...computed, style: 'regular'}],
        [{...computed, renameBlocked: true}],
    ];
    for (const uses of alternatives) {
        const result = mergeCsharpShaderConfigurations([graph([computed]), graph(uses)]);
        assert.equal(result.files[0].uses[0].renameBlocked, true);
    }
});

test('disagreeing source snapshots and failed compilation graphs invalidate the rename index', () => {
    const stale = mergeCsharpShaderConfigurations([graph([computed]), graph([computed], [], 'changed')]);
    assert.equal(stale.failed, true);
    assert.deepEqual(stale.files, []);
    const unavailable = mergeCsharpShaderConfigurations([graph([computed]), {files: [], failed: true}]);
    assert.equal(unavailable.failed, true);
});

test('regular C# replacement literals escape Unicode line separators', () => {
    assert.equal(encodeCsharpShaderName('Example/\u2028Name\u2029', 'regular'), 'Example/\\u2028Name\\u2029');
});
