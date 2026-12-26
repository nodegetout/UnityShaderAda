const assert = require('node:assert/strict');
const {test} = require('node:test');
const {scanHlslFunctionBindings} = require('../out/hlslFunctionBindings');

test('indexes HLSL declarations, typed argument ranges and guarded occurrences', () => {
    const text = `// 🧪 with exact UTF-16 offsets
#ifndef SAMPLE_INCLUDED
#define SAMPLE_INCLUDED 1
#pragma vertex Vert
#pragma fragment Frag
#pragma surface Surf Standard
#pragma kernel Kernel
float tone(in float x);
float tone(uint x) { return x; }
float tone(out float2 x, half gain = 0.0h) { return gain; }
float Vert(void) : SV_Target
{
    float a = tone(2u);
    float b = tone(-1.0f);
    float c = tone(float2(0, 1), 0.5h);
    float d = tone(object.value);
    float e = tone(call(1, 2));
    float f = object.tone(1);
    float g = Namespace::tone(1);
    float h = tone("lookup");
    float i = tone<float>(1);
    return a;
}
#if FEATURE
float branch() { return tone(1.0); }
#endif
#define LEGACY(X) X(tone)
#endif`;
    const offset = 101;
    const scan = scanHlslFunctionBindings({text, offset});
    const slice = item => text.slice(item.start - offset, item.end - offset);
    const overloads = scan.declarations.filter(item => item.name === 'tone');
    assert.deepEqual(overloads.map(item => [item.parameters.map(param => [param.type, param.qualifier, param.hasDefault]), item.prototype]), [
        [[['float', 'in', false]], true],
        [[['uint', undefined, false]], false],
        [[['float2', 'out', false], ['half', undefined, true]], false]
    ]);
    assert.ok(overloads.every(item => slice(item) === 'tone' && !item.conditional && !item.qualified));
    assert.deepEqual(scan.declarations.find(item => item.name === 'Vert').parameters, []);
    assert.equal(scan.declarations.find(item => item.name === 'branch').conditional, true);
    assert.deepEqual(scan.calls.filter(item => item.name === 'tone').map(item => [
        item.arguments.map(arg => [slice(arg), arg.type]), item.qualified, item.conditional
    ]), [
        [[['2u', 'uint']], false, false],
        [[['-1.0f', 'float']], false, false],
        [[['float2(0, 1)', 'float2'], ['0.5h', 'half']], false, false],
        [[['object.value', undefined]], false, false],
        [[['call(1, 2)', undefined]], false, false],
        [[['1', 'int']], true, false],
        [[['1', 'int']], true, false],
        [[['"lookup"', undefined]], false, false],
        [[['1.0', 'float']], false, true]
    ]);
    assert.deepEqual(scan.entries.map(item => [item.stage, slice(item)]),
        [['vertex', 'Vert'], ['fragment', 'Frag'], ['surface', 'Surf'], ['kernel', 'Kernel']]);
    assert.ok(scan.entries.every(item => !item.conditional));
    assert.ok(scan.macroNames.includes('LEGACY'));
    assert.ok(scan.uncertainNames.includes('tone'));
    assert.ok(!scan.uncertainNames.includes('Vert'));
    assert.equal(scan.balanced, true);

    const outside = scanHlslFunctionBindings({offset: 0, text: '#ifndef X\n#define X\nfloat f();\n#else\nfloat g();\n#endif'});
    assert.ok(outside.declarations.every(item => item.conditional));
    const unfinished = scanHlslFunctionBindings({offset: 0, text: 'float sample() { return tone(3;'});
    assert.equal(unfinished.balanced, false);
    assert.ok(unfinished.uncertainNames.includes('tone'));
});
