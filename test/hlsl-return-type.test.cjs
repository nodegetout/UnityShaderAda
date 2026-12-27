const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {hlslPrograms, hlslReturnTypeSelection} = require('../out/hlslFunctionIndex');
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
        const selection = hlslReturnTypeSelection({offset: 0, text}, offset + markerOffset);
        return selection ? hlslChangeSignature(selection.selection, undefined, file, inputs) : [];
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

function returnChanges(plans) {
    return plans.filter(plan => plan.title.startsWith('Change return type of '));
}

test('changes a prototype, all body returns and consumers while retaining CRLF and comments', async () => {
    const prototype = 'int /* energy */ ReturnEnergy(int x);';
    const source = [
        '#include "Shared.hlsl"',
        '// 🎨 UTF-16 offsets',
        'int ReturnEnergy(int x) {',
        '    if (x > 0) return /* keep before */ x + 1 /* keep after */;',
        '    return',
        '        -x; // second exit',
        '}',
        'void Run(int x) { int value = ReturnEnergy(x); }'
    ].join('\r\n');
    const plans = returnChanges(await workspace({'Shared.hlsl': prototype, 'Main.compute': source})
        ('Main.compute', 'int ReturnEnergy', 1));
    assert.deepEqual(plans.map(plan => plan.title), [
        "Change return type of 'ReturnEnergy' to 'float'",
        "Change return type of 'ReturnEnergy' to 'uint'"
    ]);
    const start = source.indexOf('int ReturnEnergy');
    assert.deepEqual(plans[0].files.find(edit => edit.source.file.endsWith('Main.compute')).replacements[0],
        {start, end: start + 3, text: 'float'});
    assert.deepEqual(apply(plans[0]), {
        'Shared.hlsl': 'float /* energy */ ReturnEnergy(int x);',
        'Main.compute': source.replace('int ReturnEnergy', 'float ReturnEnergy')
            .replace('*/ x + 1 /*', '*/ (float)(int)(x + 1) /*')
            .replace('        -x;', '        (float)(int)(-x);')
            .replace('= ReturnEnergy(x)', '= ((int)(ReturnEnergy(x)))')
    });
});

test('casts the complete vector call before postfix swizzles, indexing or use by other overloads', async () => {
    const source = [
        'int2 ReturnEnergy(int x) { return int2(x, -x); }',
        'float ReturnEnergy(float x) { return x; }',
        'int Consume(int2 value) { return value.x; }',
        'float Consume(float2 value) { return value.x; }',
        'void Run(int x) {',
        '    int2 pair = ReturnEnergy(x).xy;',
        '    int scalar = ReturnEnergy(x)[x & 1];',
        '    int consumed = Consume(ReturnEnergy(x));',
        '    float unaffected = ReturnEnergy(1.0f);',
        '}'
    ].join('\n');
    const plans = returnChanges(await workspace({'Main.compute': source})('Main.compute', 'int2 ReturnEnergy', 1));
    assert.deepEqual(plans.map(plan => plan.title), [
        "Change return type of 'ReturnEnergy' to 'float2'", "Change return type of 'ReturnEnergy' to 'uint2'"
    ]);
    assert.equal(apply(plans[0])['Main.compute'], source
        .replace('int2 ReturnEnergy', 'float2 ReturnEnergy')
        .replace('return int2(x, -x);', 'return (float2)(int2)(int2(x, -x));')
        .replaceAll('ReturnEnergy(x)', '((int2)(ReturnEnergy(x)))'));
});

test('withholds return type changes when uses, return statements, or external signatures are uncertain', async () => {
    const target = 'int ReturnEnergy(int x) { return x; }';
    const cases = [
        ['unknown overload binding', target + '\nfloat ReturnEnergy(float x) { return x; }\nvoid Run() { ReturnEnergy(1); }'],
        ['function macro wrapper', '#define KEEP(x) x\n' + target + '\nvoid Run(int x) { KEEP(ReturnEnergy(x)); }'],
        ['macro in return', '#define ID(x) x\n' + target.replace('return x', 'return ID(x)')],
        ['conditional return', target.replace('return x;', '\n#if SHADER_API_METAL\nreturn x;\n#else\nreturn 0;\n#endif\n')],
        ['extern prototype and definition', 'extern int ReturnEnergy(int x);\n' + target],
        ['extern definition', 'extern ' + target],
        ['export definition', 'export ' + target],
        ['pragma kernel entry', '#pragma kernel ReturnEnergy\n' + target]
    ];
    for (const [name, text] of cases) {
        assert.deepEqual(returnChanges(await workspace({'Main.compute': text})('Main.compute', 'int ReturnEnergy', 1)), [], name);
    }
});

test('combines nested call wrappers without overlapping original source ranges', async () => {
    const source = 'int ReturnEnergy(int x) { return x; }\n' +
        'void Run(int x) { int result = ReturnEnergy(ReturnEnergy(x)); }';
    const plans = returnChanges(await workspace({'Main.compute': source})('Main.compute', 'int ReturnEnergy', 1));
    assert.ok(plans[0]);
    assert.equal(apply(plans[0])['Main.compute'], 'float ReturnEnergy(int x) { return (float)(int)(x); }\n' +
        'void Run(int x) { int result = ((int)(ReturnEnergy(((int)(ReturnEnergy(x)))))); }');
});
