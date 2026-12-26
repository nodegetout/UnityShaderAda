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

test('moves the corresponding parameter and arguments in a definition, prototype and two callers with UTF-16 edits', async () => {
    const header = [
        '// 🎨 shared declaration',
        'float Blend(float amount /* scalar */,',
        '    float2 color /* vector */);',
        'float Blend(float amount, float2 color) { return amount * color.x; }'
    ].join('\r\n');
    const alpha = [
        '#include "Shared.hlsl"',
        '// 🔹 alpha',
        'void Run() { Blend(float(0.25), float2(0, 1)); }'
    ].join('\r\n');
    const beta = [
        '#include "Shared.hlsl"',
        'void Run(float amount, float2 bands) {',
        '    Blend( (amount + 1.0),',
        '        bands.xy );',
        '}'
    ].join('\r\n');
    const plan = workspace({'Shared.hlsl': header, 'Alpha.compute': alpha, 'Beta.compute': beta});
    const moves = await plan('Shared.hlsl', 'amount /* scalar */', 2);
    assert.equal(moves.length, 1);
    assert.equal(moves[0].title, "Move parameter 'amount' right");
    const headerEdits = moves[0].files.find(({source}) => source.file.endsWith('/Shared.hlsl')).replacements;
    const first = header.indexOf('float amount');
    assert.deepEqual(headerEdits[0], {
        start: first, end: first + 'float amount /* scalar */'.length, text: 'float2 color /* vector */'
    });
    assert.deepEqual(apply(moves[0]), {
        'Shared.hlsl': header
            .replace('float amount /* scalar */,\r\n    float2 color /* vector */',
                'float2 color /* vector */,\r\n    float amount /* scalar */')
            .replace('float amount, float2 color', 'float2 color, float amount'),
        'Alpha.compute': alpha.replace('float(0.25), float2(0, 1)', 'float2(0, 1), float(0.25)'),
        'Beta.compute': beta.replace('(amount + 1.0),\r\n        bands.xy', 'bands.xy,\r\n        (amount + 1.0)')
    });
    const fromCall = await plan('Beta.compute', 'bands.xy', 2);
    assert.equal(fromCall[0]?.title, "Move parameter 'color' left");
    assert.deepEqual(apply(fromCall[0]), apply(moves[0]));
});

test('targets an exact overload and verifies a swapped signature cannot collide', async () => {
    const target = 'float Shade(float scalar, float2 vectorValue) { return scalar; }';
    const other = 'float Shade(float2 first, float2 second) { return second.y; }';
    const calls = 'void Run() { Shade(float(1), float2(2, 3)); Shade(float2(0, 1), float2(2, 3)); }';
    const source = [target, other, calls].join('\n');
    const moves = await workspace({'Main.compute': source})('Main.compute', 'scalar,');
    assert.equal(moves.length, 1);
    assert.deepEqual(apply(moves[0]), {'Main.compute': source
        .replace('float scalar, float2 vectorValue', 'float2 vectorValue, float scalar')
        .replace('Shade(float(1), float2(2, 3))', 'Shade(float2(2, 3), float(1))')});
    const conflicting = source.replace(other, 'float Shade(float2 input, float other) { return other; }')
        .replace('Shade(float2(0, 1), float2(2, 3))', 'Shade(float2(0, 1), float(2))');
    assert.deepEqual(await workspace({'Main.compute': conflicting})('Main.compute', 'scalar,'), []);
    const uncertain = source.replace('Shade(float(1), float2(2, 3))', 'Shade(1, float2(2, 3))');
    assert.deepEqual(await workspace({'Main.compute': uncertain})('Main.compute', 'scalar,'), []);
});

test('withholds edits when order could affect call semantics or a preprocessing context', async () => {
    const target = 'float Shade(float scalar, float2 pair) { return scalar; }';
    const cases = [
        ['nested call', target, 'float Sample() { return 0; }\nvoid Run(float2 v) { Shade(Sample(), v); }'],
        ['increment', target, 'void Run(float x, float2 v) { Shade(x++, v); }'],
        ['volatile read', target, 'void Run(float2 v) { volatile float x = 0; Shade(x, v); }'],
        ['macro wrapped call', target, '#define KEEP(x) x\nvoid Run(float x, float2 v) { KEEP(Shade(x, v)); }'],
        ['conditional call', target, 'void Run(float x, float2 v) {\n#if SHADER_API_METAL\n Shade(x, v);\n#endif\n}'],
        ['pragma entry', '#pragma kernel Shade\n' + target, ''],
        ['output parameter', target.replace('float scalar', 'out float scalar'), 'void Run(float x, float2 v) { Shade(x, v); }'],
        ['default argument', target.replace('float2 pair', 'float2 pair = float2(0, 1)'), 'void Run(float x) { Shade(x); }'],
        ['method declaration', 'struct Test { ' + target + ' };', ''],
        ['line comment would swallow comma', target.replace('scalar,', 'scalar,\nfloat2 extra // note\n,'),
            'void Run(float x, float2 v) { Shade(x, v, v); }']
    ];
    for (const [scenario, declaration, usage] of cases) {
        const source = declaration + '\n' + usage;
        assert.deepEqual(await workspace({'Main.compute': source})('Main.compute', 'scalar'), [], scenario);
    }
});

test('rejects an otherwise editable function when line splicing or a variant macro can hide references', async () => {
    const normal = 'float Blend(float scalar, float2 pair) { return scalar; }\n' +
        'void Run(float x, float2 v) { Blend(x, v); }\n';
    async function moves(source) {
        return workspace({'Main.compute': source})('Main.compute', 'scalar,');
    }
    assert.equal((await moves(normal)).length, 1);
    const splice = ['void Other(float x, float2 v) { Bl\\', 'end(x, v); }'];
    for (const eol of ['\n', '\r\n']) {
        assert.deepEqual(await moves(normal + splice.join(eol)), [], JSON.stringify(eol));
    }
    assert.deepEqual(await moves('#pragma multi_compile _ Blend\n' + normal), []);
});

test('offers either adjacent move while keeping parameter and argument associations distinct for identical types', async () => {
    const source = [
        'float Weight(float lower, float middle, float upper) { return lower + 2 * middle + 3 * upper; }',
        'void Run(float a, float b, float c) { Weight(a, b, c); }'
    ].join('\n');
    const moves = await workspace({'Main.compute': source})('Main.compute', 'middle,');
    assert.deepEqual(moves.map(move => move.title), ["Move parameter 'middle' left", "Move parameter 'middle' right"]);
    assert.deepEqual(moves.map(move => apply(move)['Main.compute']), [
        source.replace('float lower, float middle', 'float middle, float lower').replace('Weight(a, b, c)', 'Weight(b, a, c)'),
        source.replace('float middle, float upper', 'float upper, float middle').replace('Weight(a, b, c)', 'Weight(a, c, b)')
    ]);
});
