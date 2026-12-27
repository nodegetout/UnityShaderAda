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
        return selection ? hlslChangeSignature(selection.selection, selection.parameter, file, inputs, undefined, {parameterTypeChanges: true}) : [];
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

function typeChanges(plans) {
    return plans.filter(plan => plan.title.startsWith('Change parameter '));
}

test('migrates one input in a prototype, definition, and calls while preserving the original body type', async () => {
    const header = 'int Measure(in /* keep */ int count);';
    const source = [
        '#include "Shared.hlsl"',
        '// 🎨 coordinates are UTF-16',
        'int Measure(in int amount) { int convertedAmount = amount; return convertedAmount; }',
        'void Run(int x) { Measure(x); Measure(int(2)); }'
    ].join('\r\n');
    const moves = typeChanges(await workspace({'Shared.hlsl': header, 'Main.compute': source})('Main.compute', 'amount)'));
    assert.deepEqual(moves.map(move => move.title), [
        "Change parameter 'amount' type to 'float'", "Change parameter 'amount' type to 'uint'"
    ]);
    const file = moves[0].files.find(edit => edit.source.file.endsWith('Main.compute'));
    const start = source.indexOf('int amount');
    assert.deepEqual(file.replacements[0], {start, end: start + 3, text: 'float'});
    assert.deepEqual(apply(moves[0]), {
        'Shared.hlsl': 'int Measure(in /* keep */ float count);',
        'Main.compute': source
            .replace('in int amount) {', 'in float convertedAmount2) { int amount = (int)convertedAmount2;')
            .replace('Measure(x)', 'Measure((float)(x))')
            .replace('Measure(int(2))', 'Measure((float)(int(2)))')
    });
});

test('changes only the base type for a vector and keeps the selected overload', async () => {
    const text = [
        'int Measure(int2 amount) { return amount.y; }',
        'int Measure(int amount) { return amount; }',
        'void Run() { Measure(int2(1, 2)); Measure(int(3)); }'
    ].join('\n');
    const moves = typeChanges(await workspace({'Main.compute': text})('Main.compute', 'amount)'));
    assert.deepEqual(moves.map(move => move.title), [
        "Change parameter 'amount' type to 'float2'", "Change parameter 'amount' type to 'uint2'"
    ]);
    assert.equal(apply(moves[0])['Main.compute'], text
        .replace('Measure(int2 amount) {', 'Measure(float2 convertedAmount) { int2 amount = (int2)convertedAmount;')
        .replace('Measure(int2(1, 2))', 'Measure((float2)(int2(1, 2)))'));
});

test('refuses output, defaults, macro-sensitive signatures and inexact original argument types', async () => {
    const target = 'int Measure(int amount) { return amount; }';
    const cases = [
        ['output', target.replace('int amount', 'out int amount'), 'void Run(int x) { Measure(x); }'],
        ['input-output', target.replace('int amount', 'inout int amount'), 'void Run(int x) { Measure(x); }'],
        ['default', target.replace('int amount', 'int amount = 1'), 'void Run() { Measure(); }'],
        ['macro type', '#define int uint\n' + target, 'void Run() { Measure(int(1)); }'],
        ['macro body', '#define ID(x) x\n' + target.replace('return amount', 'return ID(amount)'), 'void Run() { Measure(int(1)); }'],
        ['unproven original type', target, 'void Run() { Measure(1); }'],
        ['original type differs', target, 'void Run() { Measure(1u); }']
    ];
    for (const [reason, declaration, caller] of cases) {
        assert.deepEqual(typeChanges(await workspace({'Main.compute': declaration + '\n' + caller})
            ('Main.compute', 'amount')), [], reason);
    }
});

test('refuses migrations that collide with or can rebind existing overloads', async () => {
    const target = 'int Measure(int amount) { return amount; }';
    const source = [
        target,
        'float Measure(float value) { return value; }',
        'void Run(int oldValue, float otherValue) { Measure(oldValue); Measure(otherValue); }'
    ].join('\n');
    const moves = typeChanges(await workspace({'Main.compute': source})('Main.compute', 'amount'));
    assert.deepEqual(moves.map(move => move.title), ["Change parameter 'amount' type to 'uint'"]);
    assert.equal(apply(moves[0])['Main.compute'], source
        .replace('Measure(int amount) {', 'Measure(uint convertedAmount) { int amount = (int)convertedAmount;')
        .replace('Measure(oldValue)', 'Measure((uint)(oldValue))'));
});
