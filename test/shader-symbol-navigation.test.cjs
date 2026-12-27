const assert = require('node:assert/strict');
const {test} = require('node:test');
const {shaderSourceSymbols} = require('../out/shaderSymbols');

function at(source, name, raw, marker = raw) {
    const markerStart = source.indexOf(marker);
    assert.notEqual(markerStart, -1, marker);
    const start = source.indexOf(raw, markerStart);
    assert.ok(start >= markerStart && start + raw.length <= markerStart + marker.length, marker);
    return {name, start, end: start + raw.length};
}

function byKind(symbols, kind) {
    return symbols.filter(symbol => symbol.kind === kind)
        .map(({name, start, end}) => ({name, start, end}))
        .sort((left, right) => left.start - right.start);
}

test('indexes ShaderLab names and real property declarations, preserving the canonical Pass label', () => {
    const source = [
        '// 🎨 Shader "Fake/Comment"',
        'Shader "Fixture/Symbols" {',
        '    Properties {',
        '        [HDR] [MainColor] _Tint ("Text with _False (and delimiters)", Color) = (1,0,0,1)',
        '        [PowerSlider(2)] _Threshold ("Threshold", Range(0.0, 2.0)) = 1',
        '        _Tex ("Input texture", 2D) = "white" {}',
        '        _Cube ("Cube texture", Cube) = "" {}',
        '        // _Ghost ("Comment", Float) = 1',
        '    }',
        '    SubShader {',
        '        Tags { "Name" = "NoPass" }',
        '        Pass { Name "ForwardLit" }',
        '        Pass { Name "ShadowCaster" }',
        '        UsePass "Other/NOT-A-DECLARATION"',
        '    }',
        '}'
    ].join('\r\n');
    const symbols = shaderSourceSymbols(source, '.shader');
    assert.deepEqual(byKind(symbols, 'shader'), [at(source, 'Fixture/Symbols', 'Fixture/Symbols')]);
    assert.deepEqual(byKind(symbols, 'pass'), [
        at(source, 'Fixture/Symbols/FORWARDLIT', 'ForwardLit'),
        at(source, 'Fixture/Symbols/SHADOWCASTER', 'ShadowCaster')
    ]);
    assert.deepEqual(byKind(symbols, 'property'), ['_Tint', '_Threshold', '_Tex', '_Cube']
        .map(name => at(source, name, name)));
    assert.ok(!symbols.some(symbol => ['_Ghost', '_False', 'NoPass', 'Other/NOT-A-DECLARATION'].includes(symbol.name)));
});

test('indexes each shared definition once and preserves both overloads while excluding prototypes and calls', () => {
    const source = [
        'Shader "Fixture/Programs" {',
        '    // 🎨 prototypes and shared definitions',
        '    HLSLINCLUDE',
        '    float Shared(float x) { return x; }',
        '    float Prototype(float x);',
        '    float Overloaded(float x) { return x; }',
        '    float Overloaded(float x, float y) { return x + y; }',
        '    ENDHLSL',
        '    SubShader {',
        '        Pass { Name "A"',
        '            HLSLPROGRAM',
        '            float PassA(float x) { return Shared(x) + OnlyCall(x); }',
        '            ENDHLSL',
        '        }',
        '        Pass { Name "B"',
        '            HLSLPROGRAM',
        '            float PassB(float x) { return Shared(x); }',
        '            ENDHLSL',
        '        }',
        '    }',
        '}'
    ].join('\r\n');
    const symbols = shaderSourceSymbols(source, '.shader');
    assert.deepEqual(byKind(symbols, 'function'), [
        at(source, 'Shared', 'Shared', 'float Shared(float x)'),
        at(source, 'Overloaded', 'Overloaded', 'float Overloaded(float x)'),
        at(source, 'Overloaded', 'Overloaded', 'float Overloaded(float x, float y)'),
        at(source, 'PassA', 'PassA', 'float PassA(float x)'),
        at(source, 'PassB', 'PassB', 'float PassB(float x)')
    ]);
    assert.deepEqual(symbols.filter(({kind}) => kind === 'function').map(({container}) => container), [
        'Fixture/Programs · HLSLINCLUDE',
        'Fixture/Programs · HLSLINCLUDE',
        'Fixture/Programs · HLSLINCLUDE',
        'Fixture/Programs · A · HLSLPROGRAM',
        'Fixture/Programs · B · HLSLPROGRAM'
    ]);
    assert.ok(!symbols.some(symbol => symbol.name === 'Prototype' || symbol.name === 'OnlyCall'));
});

test('preserves struct member containers and identifier ranges in standalone HLSL', () => {
    const source = [
        '// 🎨 struct Ghost { float bogus; };',
        'struct Payload {',
        '    float2 uv : TEXCOORD0;',
        '    float weights[2], scale;',
        '    float Read(float index) { return weights[0] + scale + index; }',
        '    float Read(float index, float other) { return Read(index) + other; }',
        '};',
        'struct Other {',
        '    float scale;',
        '};',
        'float Global(float value) { return value; }'
    ].join('\r\n');
    const symbols = shaderSourceSymbols(source, '.hlsl');
    assert.deepEqual(byKind(symbols, 'struct'), ['Payload', 'Other'].map(name => at(source, name, name)));
    assert.deepEqual(byKind(symbols, 'field'), [
        at(source, 'uv', 'uv'), at(source, 'weights', 'weights', 'float weights[2]'), at(source, 'scale', 'scale'),
        at(source, 'scale', 'scale', 'float scale;')
    ]);
    assert.deepEqual(byKind(symbols, 'method'), [
        at(source, 'Read', 'Read', 'float Read(float index)'),
        at(source, 'Read', 'Read', 'float Read(float index, float other)')
    ]);
    assert.deepEqual(symbols.filter(symbol => symbol.kind === 'field' || symbol.kind === 'method')
        .map(({name, container}) => [name, container]).sort(), [
        ['uv', 'Payload'], ['weights', 'Payload'], ['scale', 'Payload'], ['Read', 'Payload'], ['Read', 'Payload'], ['scale', 'Other']
    ].sort());
    assert.deepEqual(byKind(symbols, 'function'), [at(source, 'Global', 'Global')]);
});

test('indexes one Compute kernel from its pragma and keeps helper functions', () => {
    const source = [
        '// 🎨 #pragma kernel Ghost',
        '#pragma kernel Run FEATURE',
        'float Utility(float x) { return x; }',
        'void Prototype();',
        '[numthreads(8,1,1)]',
        'void Run(uint3 id : SV_DispatchThreadID) { Utility(id.x); Unknown(id.x); }'
    ].join('\r\n');
    const symbols = shaderSourceSymbols(source, '.compute');
    assert.deepEqual(byKind(symbols, 'kernel'), [at(source, 'Run', 'Run', '#pragma kernel Run FEATURE')]);
    assert.deepEqual(byKind(symbols, 'function'), [at(source, 'Utility', 'Utility', 'float Utility(float x)')]);
    assert.ok(!symbols.some(symbol => ['Ghost', 'Prototype', 'Unknown'].includes(symbol.name)));
});
