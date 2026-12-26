const assert = require('node:assert/strict');
const {test} = require('node:test');
const {analyzePreprocessor, unknownMacro} = require('../out/preprocessor');
const {graphicsApis, shaderStages, variantEnvironmentMacros, resolvesVariantMacro} = require('../out/variantEnvironment');

test('models selected API and stage independently and keeps automatic branches possible', async () => {
    const auto = variantEnvironmentMacros();
    for (const api of graphicsApis) {
        const name = 'SHADER_API_' + api.toUpperCase();
        assert.equal(auto.get(name), unknownMacro);
        assert.equal(variantEnvironmentMacros({graphicsApi: api}).get(name), '1');
    }
    for (const stage of shaderStages) {
        const name = 'SHADER_STAGE_' + stage.toUpperCase();
        assert.equal(auto.get(name), unknownMacro);
        assert.equal(variantEnvironmentMacros({stage}).get(name), '1');
    }
    assert.equal(auto.get('SHADER_STAGE_HULL'), unknownMacro);
    assert.ok(!auto.has('UNITY_VERSION'));

    const source = `#if defined(SHADER_API_METAL) && SHADER_STAGE_FRAGMENT == 1
metalFragment
#elif defined(SHADER_API_VULKAN)
vulkan
#else
other
#endif`;
    const unresolved = await analyzePreprocessor(source, auto);
    for (const branch of ['metalFragment', 'vulkan', 'other']) assert.ok(unresolved.text.includes(branch));
    const metal = variantEnvironmentMacros({graphicsApi: 'metal', stage: 'fragment'});
    assert.equal(metal.get('SHADER_API_MOBILE'), unknownMacro);
    assert.ok(resolvesVariantMacro('SHADER_API_VULKAN', {graphicsApi: 'metal'}));
    assert.ok(!resolvesVariantMacro('SHADER_API_MOBILE', {graphicsApi: 'metal'}));
    assert.ok(!resolvesVariantMacro('SHADER_STAGE_VERTEX', {graphicsApi: 'metal'}));
    assert.ok(!metal.has('SHADER_API_VULKAN') && !metal.has('SHADER_STAGE_VERTEX'));
    const resolved = await analyzePreprocessor(source, metal);
    assert.ok(resolved.text.includes('metalFragment'));
    assert.ok(!resolved.text.includes('vulkan') && !resolved.text.includes('other'));
    assert.equal(resolved.text.length, source.length);
    const unknownStage = await analyzePreprocessor(source, variantEnvironmentMacros({graphicsApi: 'metal'}));
    assert.ok(unknownStage.text.includes('metalFragment') && unknownStage.text.includes('other'));
    assert.ok(!unknownStage.text.includes('vulkan'));
});

test('selects desktop/mobile platform class independently from graphics API and stage', async () => {
    const {platformClasses} = require('../out/variantEnvironment');
    assert.deepEqual(platformClasses, ['desktop', 'mobile']);
    const desktop = 'SHADER_API_DESKTOP';
    const mobile = 'SHADER_API_MOBILE';
    assert.equal(variantEnvironmentMacros({graphicsApi: 'metal'}).get(desktop), unknownMacro);
    assert.equal(variantEnvironmentMacros({graphicsApi: 'metal'}).get(mobile), unknownMacro);
    assert.ok(!resolvesVariantMacro(desktop, {graphicsApi: 'metal'}));
    const selection = {platformClass: 'mobile'};
    const macros = variantEnvironmentMacros(selection);
    assert.equal(macros.get(mobile), '1');
    assert.ok(!macros.has(desktop));
    assert.ok(resolvesVariantMacro(desktop, selection));
    assert.ok(resolvesVariantMacro(mobile, selection));
    assert.equal(macros.get('SHADER_API_METAL'), unknownMacro);
    assert.equal(macros.get('SHADER_STAGE_GEOMETRY'), unknownMacro);
    assert.ok(!resolvesVariantMacro('SHADER_API_METAL', selection));

    const source = `#if defined(${desktop}) && defined(SHADER_API_METAL) && defined(SHADER_STAGE_HULL)
desktopMetalHull
#elif defined(${mobile}) && !defined(${desktop}) && defined(SHADER_API_METAL) && SHADER_STAGE_HULL == 1
mobileMetalHull
#endif`;
    const target = {graphicsApi: 'metal', stage: 'hull'};
    for (const platformClass of platformClasses) {
        const resolved = await analyzePreprocessor(source, variantEnvironmentMacros({...target, platformClass}));
        for (const candidate of platformClasses) {
            assert.equal(resolved.text.includes(candidate + 'MetalHull'), platformClass === candidate);
        }
        assert.equal(resolved.text.length, source.length);
    }
    for (const stage of ['geometry', 'hull', 'domain']) {
        const selected = {stage};
        const onlyStage = variantEnvironmentMacros(selected);
        for (const candidate of shaderStages) {
            const name = 'SHADER_STAGE_' + candidate.toUpperCase();
            assert.equal(onlyStage.get(name), stage === candidate ? '1' : undefined);
            assert.ok(resolvesVariantMacro(name, selected));
        }
    }
});
