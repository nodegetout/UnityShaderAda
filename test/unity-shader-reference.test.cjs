const assert = require('node:assert/strict');
const {test} = require('node:test');
const {lookupUnityShaderReference} = require('../out/unityShaderReference');

test('documents canonical Unity globals and macros used in semantic highlighting', () => {
    const namesByKind = {
        variable: ['_Time', '_SinTime', '_CosTime', 'unity_DeltaTime', '_WorldSpaceCameraPos', '_ProjectionParams',
            '_ScreenParams', '_ZBufferParams', 'unity_ObjectToWorld', 'unity_WorldToObject'],
        macro: ['UNITY_MATRIX_MVP', 'UNITY_MATRIX_MV', 'UNITY_MATRIX_VP', 'UNITY_VERTEX_INPUT_INSTANCE_ID',
            'UNITY_VERTEX_OUTPUT_STEREO', 'UNITY_SETUP_INSTANCE_ID', 'UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO',
            'UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX'],
    };
    for (const [kind, names] of Object.entries(namesByKind)) {
        for (const name of names) {
            const doc = lookupUnityShaderReference(name);
            assert.equal(doc?.name, name);
            assert.equal(doc.kind, kind);
            assert.equal(doc.availability, 'unity');
            assert.match(doc.url, /^https:\/\/docs\.unity3d\.com\//);
            assert.ok(doc.syntax.includes(name));
            assert.ok(doc.summary.length);
        }
    }
});

test('uses pipeline-specific metadata and preserves canonical spelling', () => {
    const builtin = lookupUnityShaderReference('UnityObjectToClipPos');
    assert.equal(builtin.availability, 'builtin');
    assert.equal(builtin.include, 'UnityCG.cginc');
    const mainLight = lookupUnityShaderReference('GetMainLight');
    assert.equal(mainLight.availability, 'urp');
    assert.match(mainLight.include, /universal\/ShaderLibrary\/Lighting\.hlsl$/);
    assert.match(lookupUnityShaderReference('GetVertexPositionInputs').include, /Core\.hlsl$/);
    const transform = lookupUnityShaderReference('TransformObjectToHClip');
    assert.equal(transform.availability, 'srp');
    assert.match(transform.include, /core\/ShaderLibrary\/SpaceTransforms\.hlsl$/);
    for (const name of ['TEXTURE2D', 'SAMPLE_TEXTURE2D', 'SAMPLER']) {
        const doc = lookupUnityShaderReference(name);
        assert.equal(doc.availability, 'srp');
        assert.equal(doc.kind, 'macro');
    }
    assert.equal(lookupUnityShaderReference('TRANSFORM_TEX').availability, 'unity');
    for (const invalid of ['GetmainLight', 'texture2d', '_time', 'dot', 'GetFakeLight']) {
        assert.equal(lookupUnityShaderReference(invalid), undefined);
    }
});

test('suggests only unique same-length spelling edits in the allowed Unity API scope', () => {
    const {suggestUnityShaderSpelling} = require('../out/unityShaderReference');
    const urpMethod = name => suggestUnityShaderSpelling(name, ['urp'], ['function'])?.name;
    const unityMacro = name => suggestUnityShaderSpelling(name, ['unity'], ['macro'])?.name;
    assert.equal(urpMethod('GetMainLigth'), 'GetMainLight');
    assert.equal(urpMethod('GetMainLighx'), 'GetMainLight');
    assert.equal(urpMethod('GetmainLight'), 'GetMainLight');
    assert.equal(unityMacro('UNITY_MATIRX_MVP'), 'UNITY_MATRIX_MVP');
    assert.deepEqual(
        suggestUnityShaderSpelling('GetMainLigth', ['urp'], ['function']),
        lookupUnityShaderReference('GetMainLight'),
    );

    assert.equal(unityMacro('UNITY_MATRIX_MP'), undefined); // Both MV and VP are one substitution away.
    for (const input of ['GetMainLight', 'GetMainLigh', 'GetMainLightX', 'GetMainLIghT', 'GetMainLigh!', 'FakeSymbol']) {
        assert.equal(urpMethod(input), undefined, input);
    }
    assert.equal(suggestUnityShaderSpelling('GetMainLigth', ['srp'], ['function']), undefined);
    assert.equal(suggestUnityShaderSpelling('GetMainLigth', ['urp'], ['macro']), undefined);
    assert.equal(suggestUnityShaderSpelling('UNITY_MATRIX_MV', ['urp'], ['function']), undefined);
});
