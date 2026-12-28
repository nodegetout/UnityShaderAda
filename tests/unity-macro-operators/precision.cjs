const presence = `#if defined(UNITY_UNIFIED_SHADER_PRECISION_MODEL)
#define VALUE 2
#else
#define VALUE 1
#endif`;

function overload(first, second, input) {
    return `uint Choose(${first} value) { return 1; }
uint Choose(${second} value) { return 2; }
#define VALUE Choose((${input})1)`;
}

exports.cases = {
    PrecisionMacro: presence,
    HalfFloat: overload('half', 'float', 'half'),
    HalfMin16: overload('half', 'min16float', 'half'),
    FloatMin16: overload('float', 'min16float', 'half'),
    FixedFloat: overload('fixed', 'float', 'fixed'),
    FixedHalf: overload('fixed', 'half', 'fixed'),
    FloatMin16Fixed: overload('float', 'min16float', 'fixed'),
};

const plain = {HalfFloat: 1, HalfMin16: 1, FloatMin16: 1, FixedFloat: null, FixedHalf: null, FloatMin16Fixed: null};
for (const name of ['PrecisionMacro', ...Object.keys(plain)]) exports.cases['Plain' + name] = exports.cases[name];

exports.computeNames = ['PrecisionMacro', 'HalfFloat', 'HalfMin16', 'FloatMin16'];
for (const name of ['HalfFloat', 'HalfMin16', 'FloatMin16']) {
    exports.cases[name + 'Constructor'] = exports.cases[name].replace('(half)1', 'half(1)');
    exports.computeNames.push(name + 'Constructor');
}

exports.expected = {
    PlatformDefault: {
        serializedValue: 0,
        shader: {PrecisionMacro: 1, HalfFloat: null, HalfMin16: 1, FloatMin16: 1,
            FixedFloat: null, FixedHalf: null, FloatMin16Fixed: 1},
    },
    Unified: {
        serializedValue: 1,
        shader: {PrecisionMacro: 2, HalfFloat: 1, HalfMin16: null, FloatMin16: 2,
            FixedFloat: 1, FixedHalf: null, FloatMin16Fixed: 2},
    },
};

exports.verify = (model, lines, settings) => {
    const {shader, serializedValue} = exports.expected[model];
    const yaml = '  shaderPrecisionModel: ' + serializedValue;
    if (!settings.split(/\r?\n/).includes(yaml))
        throw new Error('Expected serialized PlayerSettings field ' + yaml.trim());
    if (!lines.includes('UNITY_MACRO_OPERATORS_PRECISION ' + model))
        throw new Error('Missing configured ShaderPrecisionModel ' + model);
    const plainCases = Object.fromEntries(Object.entries({PrecisionMacro: shader.PrecisionMacro, ...plain})
        .map(([name, result]) => ['Plain' + name, result]));
    for (const [name, result] of Object.entries({...shader, ...plainCases})) {
        const prefix = 'UNITY_MACRO_OPERATORS_CASE ' + name + ' ';
        const suffix = result === null ? ' error=True' : ' error=False pixel=' + result + ',255,0,255';
        if (!lines.some(line => line.startsWith(prefix) && line.endsWith(suffix)))
            throw new Error('Unexpected ShaderLab precision result for ' + name);
        const diagnostic = 'UNITY_MACRO_OPERATORS_COMPILER ' + name + ' Error Metal ';
        const pattern = name.startsWith('Plain') ? /(?:undeclared|unrecognized) identifier 'fixed'$/ : /redefinition of 'Choose'$/;
        if (result === null && !lines.some(line => line.startsWith(diagnostic) && pattern.test(line)))
            throw new Error('Missing precision compiler error for ' + name);
    }
    for (const name of exports.computeNames) {
        const result = name === 'PrecisionMacro' ? shader.PrecisionMacro : 1;
        if (!lines.includes('UNITY_MACRO_OPERATORS_PRECISION_COMPUTE ' + name + ' value=' + result))
            throw new Error('Unexpected Compute precision result for ' + name);
    }
    console.log(yaml);
};

exports.computeSource = (definitions) => `#pragma kernel Run
${definitions}
RWStructuredBuffer<uint> Output;
[numthreads(1, 1, 1)]
void Run(uint3 threadID : SV_DispatchThreadID) { Output[threadID.x] = VALUE; }
`;
