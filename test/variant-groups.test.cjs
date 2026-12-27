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

test('maps material keywords to groups and keeps competing enabled choices', () => {
    const groups = readVariantGroups(['#pragma shader_feature_local _ EFFECT\n#pragma multi_compile_local RED BLUE']);
    const [effect, color] = groups.map(group => group.id);
    assert.deepEqual(materialVariantSelections(groups, ['RED', 'UNRELATED']), {
        selections: {[effect]: '', [color]: 'RED'}, unresolved: []
    });
    assert.deepEqual(materialVariantSelections(groups, ['EFFECT', 'RED', 'BLUE']), {
        selections: {[effect]: 'EFFECT', [color]: ['RED', 'BLUE']}, unresolved: []
    });
    assert.deepEqual(materialVariantSelections(groups, []), {
        selections: {[effect]: ''}, unresolved: ['RED / BLUE']
    });
});

test('reads unconditional skip directives and preserves authored variant group IDs and none choices', () => {
    const {applyVariantSkips, readVariantPragmas} = require('../out/variantGroups');
    const sources = [[
        '#pragma multi_compile_vertex SHARED VERTEX_ONLY',
        '#pragma multi_compile_local_fragment SHARED',
        '#pragma shader_feature_local _ SHARED',
        '#pragma multi_compile _ KEEP',
        '#pragma skip_variants EXTRA \\',
        ' SHARED // KEEP',
        '#pragma skip_variants SHARED __',
        '#pragma skip_variants_fragment KEEP',
        '#pragma skip_variants "KEEP"',
        '// #pragma skip_variants KEEP',
        '/* #pragma skip_variants KEEP */',
        '#if 0',
        '#pragma skip_variants KEEP',
        '#else',
        '#pragma skip_variants KEEP',
        '#endif',
    ].join('\r\n')];
    const {groups, skippedKeywords} = readVariantPragmas(sources);
    assert.deepEqual(skippedKeywords, ['EXTRA', 'SHARED']);
    assert.deepEqual(groups, readVariantGroups(sources));

    const filtered = applyVariantSkips(groups, skippedKeywords);
    assert.deepEqual(filtered.map(group => [group.keywords, group.allowsNone, group.removedKeywords, group.stripped]), [
        [['VERTEX_ONLY'], false, ['SHARED'], false],
        [[], false, ['SHARED'], true],
        [[], true, ['SHARED'], false],
        [['KEEP'], true, [], false],
    ]);
    assert.deepEqual(filtered.map(group => group.id), groups.map(group => group.id));
    assert.deepEqual(groups.map(group => group.keywords), [['SHARED', 'VERTEX_ONLY'], ['SHARED'], ['SHARED'], ['KEEP']]);
    assert.deepEqual([...selectedVariantMacros(filtered, {[groups[0].id]: 'SHARED'})], [['VERTEX_ONLY', '1']]);

    const [authoredEmpty] = applyVariantSkips([{id: 'empty', keywords: [], allowsNone: false, pragma: 'multi_compile'}], skippedKeywords);
    assert.equal(authoredEmpty.stripped, false);
});
