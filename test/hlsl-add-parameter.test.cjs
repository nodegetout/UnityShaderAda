const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {hlslPrograms, hlslSignatureSelection} = require('../out/hlslFunctionIndex');
const {hlslChangeSignature} = require('../out/hlslChangeSignature');

const root = '/project/Assets';

function workspace(files) {
    const sources = new Map(Object.entries(files).map(([name, text]) => [path.join(root, name), text]));
    const inputs = {
        programs: [...sources].filter(([file]) => file.endsWith('.compute')).flatMap(([file, text]) => hlslPrograms(file, text)),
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
            assert.ok(previousEnd <= start && start <= end && end <= source.text.length);
            patched += source.text.slice(previousEnd, start) + text;
            previousEnd = end;
        }
        return [path.basename(source.file), patched + source.text.slice(previousEnd)];
    }));
}

function additions(moves) {
    return moves.filter(move => move.title.startsWith('Add '));
}

test('maps actual edits back to the source after virtually removing the selected surplus argument', async () => {
    const header = 'float Blend(float value);';
    const selected = [
        '#include "Shared.hlsl"',
        '// 🎨 source with a following definition and caller',
        'void Run() { Blend(float(1), 0.25f); }',
        'float Blend(float value) { return value; }',
        'void Later() { Blend(float(2)); }'
    ].join('\r\n');
    const moves = additions(await workspace({'Shared.hlsl': header, 'Main.compute': selected})('Main.compute', '0.25f'));
    assert.deepEqual(moves.map(move => move.title), [
        "Add parameter 'newParameter' to signature and calls",
        "Add optional parameter 'newParameter' with selected default"
    ]);
    assert.deepEqual(apply(moves[0]), {
        'Shared.hlsl': 'float Blend(float value, float newParameter);',
        'Main.compute': selected.replace('float value)', 'float value, float newParameter)')
            .replace('Blend(float(2))', 'Blend(float(2), 0.25f)')
    });
    assert.deepEqual(apply(moves[1]), {
        'Shared.hlsl': 'float Blend(float value, float newParameter = 0.25f);',
        'Main.compute': selected.replace('float value)', 'float value, float newParameter)')
    });

    const shared = header + '\nfloat Blend(float value) { return value; }';
    const main = selected.replace('float Blend(float value) { return value; }\r\n', '');
    const other = '#include "Shared.hlsl"\nvoid Run() { Blend(float(3)); }';
    const across = additions(await workspace({'Shared.hlsl': shared, 'Main.compute': main, 'Other.compute': other})
        ('Main.compute', '0.25f'));
    assert.equal(across.length, 2);
    assert.equal(apply(across[0])['Other.compute'], other.replace('Blend(float(3))', 'Blend(float(3), 0.25f)'));
    assert.equal(Object.hasOwn(apply(across[1]), 'Other.compute'), false);
});

test('inserts at the selected middle slot and supports zero-argument and explicit void declarations', async () => {
    for (const [declaration, selectedCall, ordinaryCall, marker, updatedDeclaration, updatedOrdinary] of [
        ['float Blend(float a, float b)', 'Blend(float(1), 7u, float(2))', 'Blend(float(3), float(4))', '7u',
            'float Blend(float a, uint newParameter, float b)', 'Blend(float(3), 7u, float(4))'],
        ['float Blend()', 'Blend(7u)', 'Blend()', '7u',
            'float Blend(uint newParameter)', 'Blend(7u)'],
        ['float Blend(/* no existing parameter */ void)', 'Blend(7u)', 'Blend()', '7u',
            'float Blend(/* no existing parameter */ uint newParameter)', 'Blend(7u)']
    ]) {
        const source = `${declaration} { return 0; }\nvoid Run() { ${selectedCall}; ${ordinaryCall}; }`;
        const moves = additions(await workspace({'Main.compute': source})('Main.compute', marker));
        assert.ok(moves.length, declaration);
        assert.equal(apply(moves[0])['Main.compute'], `${updatedDeclaration} { return 0; }\nvoid Run() { ${selectedCall}; ${updatedOrdinary}; }`);
        assert.equal(moves.length, declaration.includes('float a') ? 1 : 2);
    }
});

test('keeps a prior default on its prototype and leaves omitted calls alone', async () => {
    const body = 'float Blend(float value, float amount) { return value; }';
    const source = [
        'float Blend(float value, float amount = 0.125f);',
        body,
        'void Run() { Blend(float(1), float(2), 0.25f); Blend(float(3)); }'
    ].join('\n');
    const moves = additions(await workspace({'Main.compute': source})('Main.compute', '0.25f'));
    assert.deepEqual(moves.map(move => move.title), ["Add optional parameter 'newParameter' with selected default"]);
    assert.equal(apply(moves[0])['Main.compute'], source
        .replace('0.125f);', '0.125f, float newParameter = 0.25f);')
        .replace(body, body.replace('float amount)', 'float amount, float newParameter)')));
});

test('uses typed zero at other call sites for a local and avoids capturing existing names', async () => {
    const source = [
        'float gain;',
        'float Blend(float value) { return gain * value; }',
        'void Run(float gain) { Blend(float(1), gain); Blend(float(2)); }'
    ].join('\n');
    const moves = additions(await workspace({'Main.compute': source})('Main.compute', 'gain);'));
    assert.deepEqual(moves.map(move => move.title), [
        "Add parameter 'gain2' (use zero at other calls)",
        "Add optional parameter 'gain2' (default to zero)"
    ]);
    assert.equal(apply(moves[0])['Main.compute'], source
        .replace('float value)', 'float value, float gain2)')
        .replace('Blend(float(2))', 'Blend(float(2), (float)0)'));
    assert.equal(apply(moves[1])['Main.compute'], source.replace('float value)', 'float value, float gain2 = (float)0)'));
});

test('preserves CRLF, line-sensitive physical locations and comment placement at insertion sites', async () => {
    const source = [
        '// 🎨',
        'float Blend(float first, // retained first parameter comment',
        '    float second) { return first + second; }',
        'void Run() {',
        '    Blend(float(1), 7u, float(2));',
        '    Blend(float(3), // retained first argument comment',
        '        float(4));',
        '}',
        'int Marker() { return __LINE__; }'
    ].join('\r\n');
    const moves = additions(await workspace({'Main.compute': source})('Main.compute', '7u'));
    assert.equal(moves.length, 1);
    const updated = apply(moves[0])['Main.compute'];
    assert.equal(updated, source
        .replace('float first, //', 'float first, uint newParameter, //')
        .replace('float(3), //', 'float(3), 7u, //'));
});

test('withholds addition for an existing arity, multiple extras, unsafe expressions and unstable bindings', async () => {
    const target = 'float Blend(float value) { return value; }\n';
    const cases = [
        ['existing overload arity', target + 'float Blend(float a, float b) { return b; }\nvoid Run() { Blend(float(1), 0.25f); }', '0.25f'],
        ['two extras', target + 'void Run() { Blend(float(1), 0.25f, 7u); }', '0.25f'],
        ['increment', target + 'void Run(float x) { Blend(float(1), x++); }', 'x++'],
        ['nested effectful call', 'float GetValue() { return 0; }\n' + target +
            'void Run() { Blend(float(1), GetValue()); }', 'GetValue());'],
        ['macro value', '#define EXTRA 7u\n' + target + 'void Run() { Blend(float(1), EXTRA); }', 'EXTRA);'],
        ['macro wraps original call', '#define KEEP(x) x\n' + target + 'void Run() { KEEP(Blend(float(1), 7u)); }', '7u'],
        ['macro in declaration body', '#define VALUE value\n' + target.replace('return value', 'return VALUE') +
            'void Run() { Blend(float(1), 7u); }', '7u'],
        ['reduced call is ambiguous', target + 'float Blend(uint value) { return 0; }\nvoid Run() { Blend(1, 7u); }', '7u']
    ];
    for (const [kind, text, marker] of cases) {
        assert.deepEqual(additions(await workspace({'Main.compute': text})('Main.compute', marker)), [], kind);
    }
});

test('rejects generated type and default tokens that are macros in another consuming program', async () => {
    const common = 'float Blend(float value) { return value; }';
    const selected = '#include "Common.hlsl"\nvoid Run() { Blend(float(1), float2(3, 4)); }';
    const other = '#include "Common.hlsl"\nvoid Run(float value) { Blend(value); }';
    async function plans(otherSource) {
        return additions(await workspace({'Common.hlsl': common, 'Main.compute': selected, 'Other.compute': otherSource})
            ('Main.compute', 'float2(3'));
    }
    const positive = await plans(other);
    assert.equal(positive.length, 2);
    assert.equal(apply(positive[0])['Other.compute'], other.replace('Blend(value)', 'Blend(value, float2(3, 4))'));
    assert.deepEqual(await plans(other.replace('void Run', '#define float2(x,y) (x++)\nvoid Run')), []);
    assert.deepEqual(await plans('#define float2 float3\n' + other), []);
});
