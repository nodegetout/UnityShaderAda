const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {hlslPrograms, hlslSignatureSelection} = require('../out/hlslFunctionIndex');
const {hlslChangeSignature} = require('../out/hlslChangeSignature');

const root = '/project/Assets';

function workspace(files) {
    const sources = new Map(Object.entries(files).map(([name, text]) => [path.join(root, name), text]));
    const inputs = {
        programs: [...sources].flatMap(([file, text]) => hlslPrograms(file, text)),
        async read(file) {
            const text = sources.get(file);
            return text === undefined ? undefined : {file, text, version: null};
        },
        async resolve(file, specifier) {
            const candidate = path.resolve(path.dirname(file), specifier);
            return sources.has(candidate) ? candidate : undefined;
        },
        cancelled: () => false,
        editorIncludes: false
    };
    return async (name, marker, markerOffset = 0) => {
        const file = path.join(root, name);
        const text = sources.get(file);
        const offset = text.indexOf(marker);
        assert.notEqual(offset, -1, marker);
        const selection = hlslSignatureSelection({offset: 0, text}, offset + markerOffset);
        return selection ? hlslChangeSignature(selection.selection, selection.parameter, file, inputs) : [];
    };
}

function apply(plan) {
    return Object.fromEntries(plan.files.map(({source, replacements}) => {
        let previousEnd = 0;
        let patched = '';
        for (const {start, end, text} of replacements) {
            assert.ok(previousEnd <= start && start < end && end <= source.text.length);
            patched += source.text.slice(previousEnd, start) + text;
            previousEnd = end;
        }
        return [path.basename(source.file), patched + source.text.slice(previousEnd)];
    }));
}

function removal(moves, name = 'spare') {
    return moves.find(move => move.title === `Remove unused parameter '${name}'`);
}

test('removes a default inherited from a prototype and updates only the explicit caller', async () => {
    const header = 'float Blend(float value, float spare = 1.0);';
    const explicit = '#include "Shared.hlsl"\nvoid Run() { Blend(float(4), float(2)); }';
    const omitted = '#include "Shared.hlsl"\nvoid Run() { Blend(float(6)); }';
    const definition = 'float Blend(float value, float spare) { return value; }';
    const moves = workspace({'Shared.hlsl': header + '\n' + definition, 'Explicit.compute': explicit, 'Omitted.compute': omitted});
    const plan = removal(await moves('Shared.hlsl', 'spare ='));
    assert.ok(plan);
    assert.deepEqual(apply(plan), {
        'Shared.hlsl': 'float Blend(float value);\nfloat Blend(float value) { return value; }',
        'Explicit.compute': explicit.replace(', float(2)', '')
    });
});

test('deletes only the unused slot and delimiter for first, middle, last and sole arguments', async () => {
    for (const [params, argumentsText, expectedParams, expectedArguments] of [
        ['float spare, float keep, float also', 'float(1), float(2), float(3)', 'float keep, float also', 'float(2), float(3)'],
        ['float keep, float spare, float also', 'float(1), float(2), float(3)', 'float keep, float also', 'float(1), float(3)'],
        ['float keep, float also, float spare', 'float(1), float(2), float(3)', 'float keep, float also', 'float(1), float(2)'],
        ['float spare', 'float(1)', '', '']
    ]) {
        const source = `float Blend(${params}) { return 0; }\nvoid Run() { Blend(${argumentsText}); }`;
        const plan = removal(await workspace({'Main.compute': source})('Main.compute', 'spare'));
        assert.ok(plan, params);
        assert.deepEqual(apply(plan), {'Main.compute': source.replace(params, expectedParams).replace(argumentsText, expectedArguments)});
    }
});

test('leaves CRLF and physical line positions stable when the file references __LINE__', async () => {
    const text = [
        '// 🎨 width must be UTF-16',
        'float Blend(float keep /* adjacent comment */,',
        '    float spare /* removed comment */',
        ') { return keep; }',
        'void Run() { Blend(float(5),',
        '    float(9)',
        '); }',
        'int Marker() { return __LINE__; }'
    ].join('\r\n');
    const plan = removal(await workspace({'Main.compute': text})('Main.compute', 'spare'));
    assert.ok(plan);
    const result = apply(plan)['Main.compute'];
    assert.equal(plan.files[0].replacements[0].start, text.indexOf(',\r\n'));
    assert.equal(result, text.replace(',\r\n    float spare /* removed comment */', '\r\n')
        .replace(',\r\n    float(9)', '\r\n'));
    assert.equal(result.split('\r\n').findIndex(line => line.includes('__LINE__')),
        text.split('\r\n').findIndex(line => line.includes('__LINE__')));
});

test('distinguishes lexical shadowing and same-named member accesses from uses of a parameter', async () => {
    const text = [
        'struct Payload { float spare; };',
        'float Blend(float x, float spare) {',
        '    Payload value;',
        '    value.spare = x;',
        '    { float spare = x + 1.0; value.spare += spare; }',
        '    return value.spare;',
        '}',
        'void Run() { Blend(float(5), float(9)); }'
    ].join('\n');
    const plan = removal(await workspace({'Main.compute': text})('Main.compute', 'spare)'));
    assert.ok(plan);
    assert.deepEqual(apply(plan), {'Main.compute': text.replace(', float spare)', ')').replace(', float(9)', '')});
});

test('withholds parameter deletion for uses, effects, conditional defaults and entry points', async () => {
    const target = 'float Blend(float keep, float spare) { return keep; }';
    const normalCall = 'void Run() { Blend(float(5), float(9)); }';
    const cases = [
        ['read', target.replace('return keep', 'return keep + spare'), normalCall],
        ['write', target.replace('return keep', 'spare = keep; return keep'), normalCall],
        ['out', target.replace('float spare', 'out float spare'), 'void Run(float x) { Blend(float(5), x); }'],
        ['inout', target.replace('float spare', 'inout float spare'), 'void Run(float x) { Blend(float(5), x); }'],
        ['side effect', target, 'void Run(float x) { Blend(float(5), x++); }'],
        ['call side effect', target, 'float Sample() { return 0; }\nvoid Run() { Blend(float(5), Sample()); }'],
        ['array dimensions in body', 'float Blend(float keep, int spare) { float xs[spare]; return keep; }', ''],
        ['array dimensions in parameter', 'float Blend(int spare, float values[spare]) { return 0; }', ''],
        ['conditional default', '#if SHADER_API_METAL\nfloat Blend(float keep, float spare = 1);\n#endif\n' + target,
            'void Run() { Blend(float(5)); }'],
        ['pragma entry', '#pragma kernel Blend\n' + target, ''],
        ['prototype without definition', 'extern float Blend(float keep, float spare);', normalCall],
        ['extern prototype and normal definition', 'extern float Blend(float keep, float spare);\n' + target, normalCall],
        ['extern definition', 'extern ' + target, normalCall],
        ['export definition', 'export ' + target, normalCall]
    ];
    for (const [kind, declaration, caller] of cases) {
        const plan = removal(await workspace({'Main.compute': declaration + '\n' + caller})('Main.compute', 'spare'));
        assert.equal(plan, undefined, kind);
    }
});

test('refuses a reduced arity that collides with or can steal from an overload', async () => {
    const target = 'float Blend(float keep, float spare) { return keep; }';
    for (const [other, call] of [
        ['float Blend(float keep) { return keep; }', 'Blend(float(5));'],
        ['float Blend(int keep) { return keep; }', 'Blend(float(5));']
    ]) {
        const text = target + '\n' + other + '\nvoid Run() { ' + call + ' }';
        assert.equal(removal(await workspace({'Main.compute': text})('Main.compute', 'spare')), undefined, other);
    }
});
