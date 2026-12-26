const assert = require('node:assert/strict');
const {test} = require('node:test');
const {materialVariantSelections, readVariantGroups, selectedVariantMacros} = require('../out/variantGroups');

test('catalogs explicit Unity variant groups and resolves valid per-group choices', () => {
    const groups = readVariantGroups([
        [
            '#pragma shader_feature_local_fragment EFFECT',
            '#pragma multi_compile_vertex FIRST \\',
            ' SECOND // comment',
            '#pragma multi_compile_local _ QUALITY',
            '#pragma multi_compile_fragment __ DETAIL',
            '#pragma shader_feature FOO BAR',
            '#pragma multi_compile_fog',
            '// #pragma multi_compile COMMENT',
            '/* #pragma multi_compile BLOCK */',
            '#if defined(UNDECIDED)'
        ].join('\r\n'),
        [
            '#pragma shader_feature_local OMITTED',
            '#endif',
            '#pragma multi_compile_vertex SECOND FIRST',
            '#pragma multi_compile "invalid"',
            '#pragma multi_compile',
            '#pragma multi_compile __'
        ].join('\n')
    ]);
    assert.deepEqual(groups.map(({keywords, allowsNone}) => [keywords, allowsNone]), [
        [['EFFECT'], true], [['FIRST', 'SECOND'], false], [['QUALITY'], true],
        [['DETAIL'], true], [['FOO', 'BAR'], false]
    ]);
    const [effect, mode, quality, detail, feature] = groups.map(group => group.id);
    assert.deepEqual([...selectedVariantMacros(groups, {})], [['FIRST', '1'], ['FOO', '1']]);
    assert.deepEqual([...selectedVariantMacros(groups, {
        [effect]: 'EFFECT', [mode]: 'SECOND', [quality]: '', [detail]: 'unlisted', [feature]: ''
    })], [['EFFECT', '1'], ['SECOND', '1'], ['FOO', '1']]);
    assert.equal(readVariantGroups(['#pragma multi_compile_vertex SECOND FIRST'])[0].id, mode);
});

test('maps material keywords onto one choice per explicit group', () => {
    const groups = readVariantGroups(['#pragma shader_feature_local _ EFFECT\n#pragma multi_compile_local RED BLUE']);
    const [effect, color] = groups.map(group => group.id);
    assert.deepEqual(materialVariantSelections(groups, ['RED', 'UNRELATED']), {
        selections: {[effect]: '', [color]: 'RED'}, unresolved: []
    });
    assert.deepEqual(materialVariantSelections(groups, ['EFFECT', 'RED', 'BLUE']), {
        selections: {[effect]: 'EFFECT'}, unresolved: ['RED / BLUE']
    });
    assert.deepEqual(materialVariantSelections(groups, []), {
        selections: {[effect]: ''}, unresolved: ['RED / BLUE']
    });
});
