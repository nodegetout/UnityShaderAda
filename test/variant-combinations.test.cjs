const assert = require('node:assert/strict');
const {test} = require('node:test');
const {countVariantCombinations} = require('../out/variantCombinations');
const {applyVariantSkips, readVariantGroups} = require('../out/variantGroups');

const groups = (lines, skipped = []) => applyVariantSkips(readVariantGroups([lines.join('\n')]), skipped);

test('counts disjoint explicit choices, including the no-keyword choice after filtering', () => {
    const filtered = groups([
        '#pragma multi_compile _ KEEP CUT',
        '#pragma shader_feature_local UNIQUE',
        '#pragma multi_compile_vertex FIRST SECOND THIRD',
    ], ['CUT']);
    assert.deepEqual(countVariantCombinations(filtered, true), {
        declarationProduct: '12', status: 'exact', capped: false,
    });
    assert.deepEqual(countVariantCombinations([], true), {
        declarationProduct: '1', status: 'exact', capped: false,
    });
    assert.deepEqual(countVariantCombinations(groups(['#pragma shader_feature_local UNIQUE'], ['UNIQUE']), true), {
        declarationProduct: '1', status: 'exact', capped: false,
    });
});

test('marks repeated keywords as an upper bound and incomplete catalogs as partial counts', () => {
    const filtered = groups([
        '#pragma multi_compile _ SHARED LEFT',
        '#pragma multi_compile_local _ SHARED RIGHT',
    ]);
    assert.deepEqual(countVariantCombinations(filtered, true), {
        declarationProduct: '9', status: 'upper-bound', capped: false,
    });
    assert.deepEqual(countVariantCombinations(filtered, false), {
        declarationProduct: '9', status: 'incomplete', capped: false,
    });
    assert.deepEqual(countVariantCombinations([], false), {
        declarationProduct: '1', status: 'incomplete', capped: false,
    });
});

test('caps large products and still observes a later fully stripped required group', () => {
    const lines = Array.from({length: 101}, (_, index) => `#pragma multi_compile _ OPTION_${index}`);
    assert.deepEqual(countVariantCombinations(groups(lines), true), {
        declarationProduct: '1000000000000000000000000000000', status: 'exact', capped: true,
    });
    const overlapping = groups([...lines, '#pragma multi_compile_local _ OPTION_0']);
    assert.equal(countVariantCombinations(overlapping, true).status, 'upper-bound');
    const impossible = groups([...lines, '#pragma multi_compile MUST_HAVE'], ['MUST_HAVE']);
    assert.deepEqual(countVariantCombinations(impossible, true), {
        declarationProduct: '0', status: 'exact', capped: false,
    });
    assert.deepEqual(countVariantCombinations(impossible, false), {
        declarationProduct: '0', status: 'incomplete', capped: false,
    });
});
