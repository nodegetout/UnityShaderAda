const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {hlslFunctionSelection, hlslProgramCalls, hlslPrograms, indexHlslFunction,
    partialHlslFunctionSelection} = require('../out/hlslFunctionIndex');

async function analyze(declarations, body) {
    const root = path.resolve('fixture', 'overload-return');
    const file = path.join(root, 'Probe.compute');
    const header = path.join(root, 'Calls.hlsl');
    const text = ['// 🎨 UTF-16 offsets', '#include "Calls.hlsl"', ...body].join('\r\n');
    const sources = new Map([[file, text], [header, declarations.join('\r\n')]]);
    const segment = {offset: 0, text};
    const inputs = {
        programs: hlslPrograms(file, text),
        async read(name) {
            const source = sources.get(name);
            return source === undefined ? undefined : {file: name, text: source, version: null};
        },
        async resolve(from, specifier) {
            const name = path.resolve(path.dirname(from), specifier);
            return sources.has(name) ? name : undefined;
        },
        cancelled: () => false,
        editorIncludes: false,
    };
    const result = await hlslProgramCalls(file, segment, inputs);
    assert.ok(result);
    function offset(call) {
        const start = text.indexOf(call);
        assert.notEqual(start, -1, call);
        const name = /[A-Za-z_]\w*$/.exec(call.slice(0, call.indexOf('(')))?.[0];
        assert.ok(name, call);
        return start + call.lastIndexOf(name, call.indexOf('('));
    }
    return {...result, header, text, offset, bind(call, newName) {
        const selection = call ? hlslFunctionSelection(segment, offset(call)) : partialHlslFunctionSelection(segment, text.length);
        assert.ok(selection, call);
        return indexHlslFunction(selection, file, {...inputs, rankOverloads: true, includeCandidates: true}, newName);
    }};
}

test('resolves qualified exact, uniquely converted, and writable output calls to their declarations', async () => {
    const result = await analyze([
        'struct ScalarPayload { float tone; };',
        'struct VectorPayload { float2 tint; };',
        'struct OutputPayload { float outputTone; };',
        'namespace Scope {',
        'ScalarPayload Build(float value) { ScalarPayload p; p.tone = value; return p; }',
        'VectorPayload Build(float2 value) { VectorPayload p; p.tint = value; return p; }',
        'VectorPayload Convert(float2 value) { return Build(value); }',
        'ScalarPayload Convert(float4 value) { return Build(value.x); }',
        'ScalarPayload Observe(in float value) { return Build(value); }',
        'OutputPayload Observe(out float2 value) { OutputPayload p; value = 0; p.outputTone = 1; return p; }',
        '}',
    ], [
        'float Read() {',
        '    float2 writable = float2(0, 0);',
        '    return Scope::Build(1.0f).tone + Scope::Build(float2(1, 2)).tint.y',
        '        + Scope::Convert(int2(1, 2)).tint.y + Scope::Observe(writable).outputTone;',
        '}',
    ]);
    for (const [call, returnType, parameter, qualifier] of [
        ['Scope::Build(1.0f)', 'ScalarPayload', 'float', undefined],
        ['Scope::Build(float2(1, 2))', 'VectorPayload', 'float2', undefined],
        ['Scope::Convert(int2(1, 2))', 'VectorPayload', 'float2', undefined],
        ['Scope::Observe(writable)', 'OutputPayload', 'float2', 'out'],
    ]) {
        const selected = result.returns.get(result.offset(call));
        assert.equal(selected?.source.file, result.header, call);
        assert.equal(selected.token.returnType, returnType, call);
        assert.equal(selected.token.parameters[0].type, parameter, call);
        if (qualifier) assert.equal(selected.token.parameters[0].qualifier, qualifier, call);
    }
    assert.deepEqual(result.issues, []);
    assert.equal(result.invalid.size, 0);
});

test('ranks arithmetic, ternary, vector, array, and nominal struct index arguments', async () => {
    const result = await analyze([
        '#ifndef CALLS_INCLUDED',
        '#define CALLS_INCLUDED',
        'struct ScalarPayload { float scalarTone; };',
        'struct VectorPayload { float2 vectorTone; };',
        'namespace Data {',
        'typedef float2 Channels;',
        'struct Sample { Channels lanes; };',
        '}',
        'struct Sample { float lanes; };',
        'namespace Scope {',
        'ScalarPayload Build(float value) { ScalarPayload payload; return payload; }',
        'VectorPayload Build(float2 value) { VectorPayload payload; return payload; }',
        '}',
        '#endif',
    ], [
        'float Read() {',
        '    float2 v = float2(3, 4);',
        '    float2 values[2];',
        '    Data::Sample samples[2];',
        '    return Scope::Build(v).vectorTone.y + Scope::Build(v + float3(1, 2, 3)).vectorTone.y',
        '        + Scope::Build(false ? v : 7.0).vectorTone.y + Scope::Build(v[1]).scalarTone',
        '        + Scope::Build(values[1]).vectorTone.y + Scope::Build(samples[1].lanes).vectorTone.y;',
        '}',
    ]);
    for (const [argument, type] of [
        ['v', 'float2'], ['v + float3(1, 2, 3)', 'float2'], ['false ? v : 7.0', 'float2'],
        ['v[1]', 'float'], ['values[1]', 'float2'], ['samples[1].lanes', 'float2'],
    ]) {
        const call = `Scope::Build(${argument})`;
        const selected = result.returns.get(result.offset(call));
        assert.equal(selected?.source.file, result.header, call);
        assert.equal(selected.token.parameters[0].type, type, call);
        assert.equal(selected.token.returnType, type === 'float' ? 'ScalarPayload' : 'VectorPayload', call);
    }
    assert.deepEqual(result.issues, []);
    assert.equal(result.invalid.size, 0);
});

test('does not bind overloads from uncertain fields, invalid indexes, or macros hidden inside compound arguments', async () => {
    const result = await analyze([
        'struct Sample {',
        '#if SHAPE',
        'float2 lanes;',
        '#else',
        'float lanes;',
        '#endif',
        '};',
        'namespace Scope {',
        'float Build(float value) { return value; }',
        'float2 Build(float2 value) { return value; }',
        '}',
    ], [
        '#pragma kernel Read SHIFT=1',
        'float Read() {',
        '    Sample samples[2];',
        '    float2 v = float2(3, 4);',
        '    Scope::Build(samples[1].lanes);',
        '    Scope::Build(v[2]);',
        '    Scope::Build(v + SHIFT);',
        '    return v.x;',
        '}',
    ]);
    assert.equal(result.returns.size, 0);
    assert.deepEqual(result.issues, []);
});

test('uses a completed inner call for signature help before the outer parenthesis is typed', async () => {
    const result = await analyze([
        'namespace Scope {',
        'float2 Seed() { return float2(1, 2); }',
        'float Select(float v) { return v; }',
        'float Select(float2 v) { return v.x; }',
        '}',
    ], ['float Read() { return Scope::Select(Scope::Seed()']);
    assert.equal((await result.bind()).active?.token.parameters[0].type, 'float2');
});

test('resolves nested user calls in the caller namespace using return types from the declaration', async () => {
    const result = await analyze([
        'namespace Scope {',
        'typedef float2 Lanes;',
        'struct Payload { Lanes lanes; };',
        'Lanes Seed(int n);',
        'Payload Pack(Lanes v) { Payload p; return p; }',
        'Lanes Select(Lanes v) { return v; }',
        'float Select(Payload v) { return v.lanes.x; }',
        'float Select(float v) { return v; }',
        'Lanes Seed(int n) { return Lanes(n, n); }',
        '}',
        'float Seed(int n) { return n; }',
    ], [
        'typedef float Lanes;',
        'float Read() {',
        '    Scope::Select(Scope::Pack(Scope::Seed(2)).lanes);',
        '    Scope::Select(Scope::Pack(Scope::Seed(5)));',
        '    Scope::Select(Scope::Select(3.0f));',
        '    return Scope::Select(Seed(4));',
        '}',
    ]);
    for (const [call, expected] of [
        ['Scope::Select(Scope::Pack(Scope::Seed(2)).lanes)', 'Lanes'], ['Scope::Pack(Scope::Seed', 'Lanes'], ['Scope::Seed(2)', 'int'],
        ['Scope::Select(Scope::Pack(Scope::Seed(5)))', 'Payload'],
        ['Scope::Select(Scope::Select', 'float'], ['Scope::Select(3.0f)', 'float'], ['Scope::Select(Seed', 'float'],
    ]) {
        const winner = result.returns.get(result.offset(call));
        assert.equal(winner?.token.parameters[0].type, expected, call);
    }
    const selected = await result.bind('Scope::Select(Scope::Pack', 'SelectVector');
    assert.equal(selected.active?.token.parameters[0].type, 'Lanes');
    assert.ok(selected.safe);
    assert.deepEqual(selected.occurrences.map(({kind}) => kind), ['declaration', 'call']);
    assert.deepEqual(result.issues, []);
});

test('blocks outer binding and rename when an inner call is ambiguous, even inside a cast', async () => {
    const result = await analyze([
        'namespace Scope {',
        'float Pick(float a, uint b) { return a; }',
        'float2 Pick(uint a, float b) { return float2(a, b); }',
        '}',
        'float Single(float v) { return v; }',
        'float Scalar(float v) { return v; }',
    ], [
        'float Read() {',
        '    Single((float)Scope::Pick(1.0f, 2.0f));',
        '    Scope::Pick(Scalar(1.0f), Scalar(2.0f));',
        '    return Single(3.0f);',
        '}',
    ]);
    const outer = result.offset('Single((float)');
    const inner = result.offset('Scope::Pick(1.0f, 2.0f)');
    const ambiguousOuter = result.offset('Scope::Pick(Scalar(1.0f), Scalar(2.0f))');
    assert.deepEqual(result.issues.map(({code, start}) => [code, start]), [
        ['hlsl-ambiguous-overload', inner], ['hlsl-ambiguous-overload', ambiguousOuter],
    ]);
    assert.equal(result.returns.has(outer), false);
    assert.ok(result.invalid.has(outer));
    assert.equal((await result.bind('Single((float)')).ambiguous, true);
    assert.equal((await result.bind('Single(3.0f)', 'RenamedSingle')).safe, false);
});

test('highlights the whole qualified call for wrong arity and the unique bad argument for a type mismatch', async () => {
    const result = await analyze([
        'namespace Scope { namespace Inner {',
        'float Build(float value, float4 shape) { return value + shape.x; }',
        '} }',
    ], [
        'float Read() {',
        '    float wrongArity = ::Scope::Inner::Build(1.0f);',
        '    return Scope::Inner::Build(1.0f, float2(1, 2));',
        '}',
    ]);
    const cases = [
        ['::Scope::Inner::Build(1.0f)', '::Scope::Inner::Build(1.0f)'],
        ['Scope::Inner::Build(1.0f, float2(1, 2))', 'float2(1, 2)'],
    ];
    assert.deepEqual(result.issues.map(({code, start, end}) => [code, result.text.slice(start, end)]),
        cases.map(([, span]) => ['hlsl-no-matching-overload', span]));
    assert.deepEqual([...result.invalid], cases.map(([call]) => result.offset(call)));
    assert.equal(result.returns.size, 0);
});

test('marks crossed rankings ambiguous for direct and deterministically expanded arguments', async () => {
    const result = await analyze([
        'namespace Scope {',
        'float Pair(float left, uint right) { return left + right; }',
        'float2 Pair(uint left, float right) { return float2(left, right); }',
        '}',
    ], [
        '#define INPUT 1.0f',
        'float Read() {',
        '    float ambiguous = Scope::Pair(1.0f, 2.0f);',
        '    return Scope::Pair(INPUT, 2.0f);',
        '}',
    ]);
    const ambiguous = result.offset('Scope::Pair(1.0f, 2.0f)');
    const macro = result.offset('Scope::Pair(INPUT, 2.0f)');
    assert.deepEqual(result.issues.map(({code, start, end}) => [code, start, end]),
        [[ambiguous, ambiguous + 'Pair'.length], [macro, macro + 'Pair'.length]].map(range => ['hlsl-ambiguous-overload', ...range]));
    assert.deepEqual([...result.invalid], [ambiguous, macro]);
    assert.equal(result.returns.has(ambiguous), false);
    assert.equal(result.returns.has(macro), false);
});

test('binds provable macro arguments at each use across includes and macro redefinitions', async () => {
    const result = await analyze([
        '#define NUMERIC_CAT(a, b) a ## b',
        '#define COERCE(t, expr) ((t)(expr))',
        '#define COMPONENT(v) ((v).y)',
        '#define VECTOR_NAME int4',
        'typedef VECTOR_NAME MacroVector;',
        'namespace MacroProbe {',
        'float Select(float value) { return value; }',
        'float Select(int4 value) { return value.x; }',
        'float Convert(float4 value) { return value.x; }',
        'float Convert(int3 value) { return value.x; }',
        '}',
    ], [
        '#define ARGUMENT NUMERIC_CAT(1., 5f)',
        'float Read() {',
        '    int4 lanes = int4(1, 2, 3, 4);',
        '    MacroProbe::Select(ARGUMENT);',
        '    MacroProbe::Select(COMPONENT(lanes) + 1.0f);',
        '    MacroProbe::Convert(COERCE(MacroVector, lanes));',
        '#undef ARGUMENT',
        '#define ARGUMENT lanes',
        '    MacroProbe::Select(ARGUMENT + int4(1, 1, 1, 1));',
        '    return 0;',
        '}',
    ]);
    assert.deepEqual(result.issues, []);
    for (const [call, type] of [
        ['MacroProbe::Select(ARGUMENT)', 'float'],
        ['MacroProbe::Select(COMPONENT(lanes) + 1.0f)', 'float'],
        ['MacroProbe::Convert(COERCE(MacroVector, lanes))', 'float4'],
        ['MacroProbe::Select(ARGUMENT + int4(1, 1, 1, 1))', 'int4'],
    ]) {
        assert.equal(result.returns.get(result.offset(call))?.token.parameters[0].type, type, call);
        const binding = await result.bind(call, 'Renamed');
        assert.equal(binding?.safe, true, call);
        assert.equal(binding.definition.token.parameters[0].type, type, call);
        if (type === 'float') assert.equal(binding.occurrences.length, 3);
    }
});

test('uses the Unity precision model in CG and retains distinct half in standalone Metal HLSL', async () => {
    const {analyzeVariant} = require('../out/variantAnalysis');
    const {unityShaderPrecisionModel} = require('../out/variantEnvironment');
    for (const [format, model, expected] of [
        ['CGPROGRAM', 'platformDefault', 'float'], ['CGPROGRAM', 'unified', 'min16float'],
        ['HLSLPROGRAM', 'platformDefault', 'float'], ['HLSLPROGRAM', 'unified', 'float'],
        ['compute', 'platformDefault', 'float'], ['compute', 'unified', 'float'],
    ]) {
        const file = path.resolve(format === 'compute' ? 'Precision.compute' : 'Precision.shader');
        const code = [
            '#if defined(UNITY_UNIFIED_SHADER_PRECISION_MODEL)',
            '#define CONTROL 2',
            '#else',
            '#define CONTROL 1',
            '#endif',
            '#define RETURN_TYPE float4',
            'namespace Lighting {',
            'float Select(float value) { return value; }',
            'RETURN_TYPE Select(min16float value) { return float4(value, 0, 0, 0); }',
            '}',
            'void Shade() { Lighting::Select((half)1); }'
        ].join('\n');
        const text = format === 'compute' ? code :
            `Shader "Precision" { SubShader { Pass {\n${format}\n${code}\n${format === 'CGPROGRAM' ? 'ENDCG' : 'ENDHLSL'}\n} } }`;
        const program = hlslPrograms(file, text)[0];
        assert.ok(program, format);
        const point = text.indexOf('Select((half)');
        const read = async name => name === file ? {file, text, version: null} : undefined;
        const resolve = async () => undefined;
        const projection = await analyzeVariant(program, file, point, new Map(), async () => text, resolve, () => false,
            {graphicsApi: 'metal', platformClass: 'desktop', shaderPrecisionModel: model}, [], undefined, undefined, true);
        const expectedMacro = model === 'unified' ? '2' : '1';
        assert.equal(projection.active.cursorMacros.get('CONTROL'), expectedMacro, format);
        const result = await hlslProgramCalls(file, program.segments[0],
            {read, resolve, projection, programs: [program], cancelled: () => false, editorIncludes: false});
        assert.equal(result?.returns.get(point)?.token.parameters[0].type, expected, format + ' ' + model);
        assert.deepEqual(result.issues, [], format + ' ' + model);
    }
    assert.equal(unityShaderPrecisionModel('PlayerSettings:\r\n  shaderPrecisionModel: 0\r\n'), 'platformDefault');
    assert.equal(unityShaderPrecisionModel('PlayerSettings:\n  shaderPrecisionModel: 1\n'), 'unified');
    assert.equal(unityShaderPrecisionModel('PlayerSettings:\n  shaderPrecisionModel: 2\n'), undefined);
});
