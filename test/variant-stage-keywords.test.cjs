const assert = require('node:assert/strict');
const {test} = require('node:test');
const {analyzePreprocessor, unknownMacro} = require('../out/preprocessor');
const {keywordStageVisibility} = require('../out/variantEnvironment');
const {applyVariantSkips, readVariantGroups, selectedVariantMacros} = require('../out/variantGroups');
const {variantKeywordStatus, variantKeywordTokens} = require('../out/variantKeywordTokens');

const modern = '6000.7.1f1';

test('evaluates stage-qualified keyword sets by compiler API and stage', () => {
    const visibility = (suffix, graphicsApi, stage, version = modern) =>
        keywordStageVisibility('multi_compile_local' + (suffix && '_' + suffix), {graphicsApi, stage}, version);
    assert.equal(visibility('', undefined, 'compute', '2019.4.41f2'), true);
    assert.equal(visibility('vertex', 'd3d11', 'vertex'), true);
    assert.equal(visibility('vertex', 'd3d11', 'fragment'), false);
    assert.equal(visibility('geometry', 'd3d11', 'geometry'), true);
    assert.equal(visibility('raytracing', 'd3d11', 'vertex'), false);
    for (const suffix of ['vertex', 'hull', 'domain']) {
        for (const stage of ['vertex', 'hull', 'domain'])
            assert.equal(visibility(suffix, 'metal', stage), true, suffix + ' / ' + stage);
        assert.equal(visibility(suffix, 'metal', 'fragment'), false);
    }
    assert.equal(visibility('fragment', 'metal', 'vertex'), false);
    assert.equal(visibility('fragment', 'metal', 'fragment'), true);
    for (const suffix of ['geometry', 'raytracing'])
        assert.equal(visibility(suffix, 'metal', 'fragment'), true);
    for (const api of ['glcore', 'gles3', 'vulkan']) {
        assert.equal(visibility('vertex', api, 'fragment'), true, api);
        assert.equal(visibility('fragment', api, undefined), true, api);
        assert.equal(visibility('vertex', api, 'compute'), undefined, api);
    }
    assert.equal(visibility('vertex', undefined, 'vertex'), true);
    assert.equal(visibility('vertex', undefined, 'fragment'), undefined);
    assert.equal(visibility('vertex', 'metal', undefined), undefined);
    assert.equal(visibility('vertex', undefined, undefined), undefined);
    assert.equal(visibility('vertex', 'metal', 'vertex', '2019.4.41f2'), undefined);
    assert.equal(visibility('vertex', 'd3d11', 'vertex', '2020.2.7f1'), undefined);
    assert.equal(visibility('vertex', 'd3d11', 'vertex', '2020.3.48f1'), true);
});

test('stage-aware macro projection keeps explicit selection order and definite overlap overrides unknown', () => {
    const groups = readVariantGroups([
        '#pragma multi_compile_vertex DEFAULT SUPPRESSED',
        '#pragma shader_feature_local_fragment _ SHARED PICKED',
        '#pragma multi_compile_vertex _ SHARED',
        '#pragma multi_compile _ SHARED',
        '#pragma multi_compile_vertex _ OFF'
    ]);
    const [required, fragment, vertex, common] = groups;
    const selections = {
        [required.id]: ['SUPPRESSED', 'DEFAULT'], [fragment.id]: ['PICKED', 'SHARED'],
        [vertex.id]: 'SHARED', [common.id]: 'SHARED'
    };
    const apiUnknown = {stage: 'fragment'};
    assert.deepEqual([...selectedVariantMacros(groups, selections, apiUnknown, modern)],
        [['DEFAULT', unknownMacro], ['SHARED', '1']]);
    assert.deepEqual([...selectedVariantMacros([...groups].reverse(), selections, apiUnknown, modern)].sort(),
        [['DEFAULT', unknownMacro], ['SHARED', '1']]);
    const metalFragment = {graphicsApi: 'metal', stage: 'fragment'};
    assert.deepEqual([...selectedVariantMacros(groups, selections, metalFragment, modern)], [['SHARED', '1']]);
    assert.deepEqual([...selectedVariantMacros(groups, {}, {graphicsApi: 'metal', stage: 'vertex'}, modern)], [['DEFAULT', '1']]);
});

test('stage-aware keywords erase only definite inactive branches and report source states consistently', async () => {
    const source = [
        '#pragma multi_compile_vertex _ VERTEX_FLAG',
        '#pragma multi_compile_fragment FRAGMENT_DEFAULT FRAGMENT_OTHER',
        '#if defined(VERTEX_FLAG)',
        'float activeVertex;',
        '#else',
        'float inactiveVertex;',
        '#endif',
        '#if FRAGMENT_DEFAULT',
        'float implicitFragment;',
        '#endif'
    ].join('\n');
    const groups = applyVariantSkips(readVariantGroups([source]), []);
    const selections = {[groups[0].id]: ['VERTEX_FLAG']};
    const refs = variantKeywordTokens([{offset: 0, text: source}]).filter(token => !token.groupId);
    const stageCases = [
        [{graphicsApi: 'metal', stage: 'vertex'}, ['enabled', 'outside-stage'], ['activeVertex'], ['inactiveVertex', 'implicitFragment']],
        [{graphicsApi: 'd3d11', stage: 'fragment'}, ['outside-stage', 'implicit'], ['inactiveVertex', 'implicitFragment'], ['activeVertex']],
        [{stage: 'fragment'}, ['stage-dependent', 'implicit'], ['activeVertex', 'inactiveVertex', 'implicitFragment'], []],
        [{graphicsApi: 'metal', stage: 'compute'}, ['stage-dependent', 'stage-dependent'], ['activeVertex', 'inactiveVertex', 'implicitFragment'], []]
    ];
    for (const [environment, statuses, visible, hidden] of stageCases) {
        assert.deepEqual(refs.map(token => variantKeywordStatus(token, groups, selections, environment, modern)), statuses);
        const evaluated = await analyzePreprocessor(source, selectedVariantMacros(groups, selections, environment, modern));
        for (const name of visible) assert.ok(evaluated.text.includes('float ' + name + ';'), name);
        for (const name of hidden) assert.ok(!evaluated.text.includes('float ' + name + ';'), name);
        if (statuses[0] === 'stage-dependent')
            assert.ok(!evaluated.inactiveDirectives.includes(source.indexOf('#if defined(VERTEX_FLAG)')) &&
                !evaluated.inactiveDirectives.includes(source.indexOf('#else')));
    }
});
