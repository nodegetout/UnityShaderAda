const assert = require('node:assert/strict');
const {test} = require('node:test');
const {hlslSemanticSpans} = require('../out/hlslBuiltinReference');

test('classifies bounded built-in HLSL uses at exact UTF-16 spans', () => {
    const source = [
        '// 🎨 lerp(a,b,c) _Time, continued ' + String.fromCharCode(92),
        'normalize(hidden) UNITY_MATRIX_VP',
        '#define TWICE(x) lerp(x,x,1) ' + String.fromCharCode(92),
        '    dot(a,b)',
        '/* normalize(_) _WorldSpaceCameraPos */',
        'float4 helper(float4 x : Sv_PoSiTiOn) : SV_TARGET0 {',
        '    UNITY_SETUP_INSTANCE_ID(x);',
        '    float t = saturate(_Time.y);',
        '    float4 p = mul(UNITY_MATRIX_MVP, x);',
        '    return lerp(p, x, t);',
        '}',
        'struct Inputs { float3 normal : NORMAL0; UNITY_VERTEX_INPUT_INSTANCE_ID };',
        'float _ScreenParams; float dot(float3 a, float3 b);',
        'float unrecognized() {',
        '    const string s = "lerp(a,b,c) _Time";',
        '    return thing._Time + thing.saturate(0) + ns::normalize(x) + pointer->dot(a,b);',
        '    return _TimeExtra + _Unknown + lerp2(x, x, 1);',
        '    return _ScreenParams + _WorldSpaceCameraPos.x;',
        '}',
    ].join('\r\n');
    const entries = hlslSemanticSpans(source, new Set(['_ScreenParams', 'NORMAL0']));
    assert.deepEqual(entries.map(({start, end, kind, builtinName}) => [source.slice(start, end), kind, builtinName]), [
        ['Sv_PoSiTiOn', 'semantic', 'SV_Position'],
        ['SV_TARGET0', 'semantic', 'SV_Target0'],
        ['UNITY_SETUP_INSTANCE_ID', 'unityMacro', 'UNITY_SETUP_INSTANCE_ID'],
        ['saturate', 'intrinsic', 'saturate'],
        ['_Time', 'unityGlobal', '_Time'],
        ['mul', 'intrinsic', 'mul'],
        ['UNITY_MATRIX_MVP', 'unityMacro', 'UNITY_MATRIX_MVP'],
        ['lerp', 'intrinsic', 'lerp'],
        ['NORMAL0', 'semantic', 'NORMAL0'],
        ['UNITY_VERTEX_INPUT_INSTANCE_ID', 'unityMacro', 'UNITY_VERTEX_INPUT_INSTANCE_ID'],
        ['_WorldSpaceCameraPos', 'unityGlobal', '_WorldSpaceCameraPos'],
    ]);
    for (let i = 1; i < entries.length; i++) assert.ok(entries[i - 1].end <= entries[i].start);

    const malformed = 'float4 f() { return "_Time lerp(a,b,c)';
    assert.deepEqual(hlslSemanticSpans(malformed), []);
});
