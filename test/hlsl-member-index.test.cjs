const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {hlslPrograms} = require('../out/hlslFunctionIndex');
const {hlslFieldSelection, indexHlslField} = require('../out/hlslMemberIndex');

const root = '/project/Assets/';
const shader = (...programs) => ['Shader "Fixture" {', 'SubShader {',
    ...programs.map(program => program.kind === 'shared'
        ? ['HLSLINCLUDE', program.text, 'ENDHLSL'].join('\n')
        : ['Pass {', 'HLSLPROGRAM', program.text, 'ENDHLSL', '}'].join('\n')),
    '}', '}'].join('\n');
const shared = text => ({kind: 'shared', text});
const pass = text => ({kind: 'pass', text});
const guarded = (name, body) => ['#ifndef ' + name, '#define ' + name, body, '#endif', ''].join('\r\n');

function project(entries) {
    const sources = new Map(Object.entries(entries).map(([name, text]) => [root + name, text]));
    const programs = () => [...sources]
        .filter(([file]) => /\.(shader|compute)$/.test(file))
        .flatMap(([file, text]) => hlslPrograms(file, text));
    return {
        sources,
        programCount: () => programs().length,
        async search(name, needle, member, newName) {
            const file = root + name;
            const text = sources.get(file);
            const offset = text.indexOf(needle) + needle.lastIndexOf(member);
            assert.equal(text.slice(offset, offset + member.length), member);
            const selection = hlslFieldSelection({offset: 0, text}, offset + 1);
            assert.deepEqual(selection, {name: member, start: offset, end: offset + member.length});
            return indexHlslField(selection, file, {
                programs: programs(),
                async read(file) {
                    const text = sources.get(file);
                    return text === undefined ? undefined : {file, text, version: file.endsWith('.shader') ? 5 : null};
                },
                async resolve(file, specifier) {
                    const next = path.posix.resolve(path.posix.dirname(file), specifier);
                    return sources.has(next) ? next : undefined;
                },
                cancelled: () => false, editorIncludes: false,
            }, newName);
        },
    };
}

function refs(result) {
    assert.equal(result.ambiguous, false);
    return result.occurrences.map(({source, start, end, declaration}) =>
        [path.basename(source.file), source.text.slice(start, end), declaration]);
}

test('deduplicates one included physical access across Passes and distinguishes same-name fields by type', async () => {
    const fixture = project({
        'Surface.shader': shader(
            shared('#include "Bridge.hlsl"'),
            pass('float First() { Primary local; return local.tone; }'),
            pass('float Second() { Unrelated local; return local.tone; }'),
        ),
        'Bridge.hlsl': guarded('BRIDGE_GUARD', '#include "Types.hlsl"\n' +
            'float Common(Primary value) { Primary alias = value; return alias.tone; }'),
        'Types.hlsl': guarded('TYPES_GUARD', 'struct Primary { float tone; };\nstruct Unrelated { half tone; };'),
    });
    assert.equal(fixture.programCount(), 2);
    const target = await fixture.search('Bridge.hlsl', 'alias.tone', 'tone', 'newTone');
    assert.equal(target.safe, true);
    assert.equal(target.conflict, false);
    assert.deepEqual(refs(target), [
        ['Types.hlsl', 'tone', true], ['Surface.shader', 'tone', false], ['Bridge.hlsl', 'tone', false],
    ]);
    const declaration = target.occurrences[0];
    assert.equal(declaration.start, declaration.source.text.indexOf('tone'));
    const independent = await fixture.search('Types.hlsl', 'half tone', 'tone');
    assert.deepEqual(refs(independent), [['Types.hlsl', 'tone', true], ['Surface.shader', 'tone', false]]);
    assert.equal(independent.safe, true);
    assert.equal(independent.occurrences[1].start, fixture.sources.get(root + 'Surface.shader').lastIndexOf('tone'));
});

test('an access with two bindings across Passes is omitted and prevents partial rename', async () => {
    const fixture = project({
        'Multi.shader': shader(
            shared('#include "Common.hlsl"'),
            pass('#include "First.hlsl"\nfloat FirstOnly() { return payload.channel; }'),
            pass('#include "Second.hlsl"\nfloat SecondOnly() { return payload.channel; }'),
        ),
        'First.hlsl': 'struct FirstType { float channel; };\nFirstType payload;',
        'Second.hlsl': 'struct SecondType { half channel; };\nSecondType payload;',
        'Common.hlsl': guarded('COMMON_GUARD', 'float Shared() { return payload.channel; }'),
    });
    const ambiguous = await fixture.search('Common.hlsl', 'payload.channel', 'channel');
    assert.deepEqual(ambiguous, {ambiguous: true});
    const first = await fixture.search('First.hlsl', 'float channel', 'channel', 'replacement');
    assert.equal(first.safe, false);
    assert.deepEqual(refs(first), [['First.hlsl', 'channel', true], ['Multi.shader', 'channel', false]]);
    const firstUse = first.occurrences[1];
    assert.equal(firstUse.start, firstUse.source.text.indexOf('channel'));
    const second = await fixture.search('Second.hlsl', 'half channel', 'channel', 'replacement');
    assert.equal(second.safe, false);
    assert.deepEqual(refs(second), [['Second.hlsl', 'channel', true], ['Multi.shader', 'channel', false]]);
});

test('unresolved pointer sites, macro arguments and missing includes cannot produce partial edits', async () => {
    for (const obstacle of [
        'float Suspicious() { return opaque->color; }',
        '#define ACCESS(name) name\nfloat Suspicious() { return ACCESS(color); }',
        '#include "Missing.hlsl"',
    ]) {
        const fixture = project({
            'Scene.shader': shader(pass('#include "Types.hlsl"\n' + obstacle +
                '\nfloat Color() { Surface local; return local.color; }')),
            'Types.hlsl': 'struct Surface { float color; };',
        });
        const result = await fixture.search('Types.hlsl', 'float color', 'color', 'updated');
        assert.equal(result.safe, false, obstacle);
        assert.equal(result.conflict, false, obstacle);
        assert.equal(refs(result)[0][2], true);
    }
});

test('checks same-struct and macro replacement conflicts without conflating distinct structs or vector swizzles', async () => {
    const fixture = project({
        'Scene.shader': shader(pass('#include "Types.hlsl"\n#define MACRO_NAME 1\n' +
            'float Use(float4 vectorValue) { Primary local; Other other; return local.r + other.foreign + vectorValue.r; }')),
        'Types.hlsl': 'struct Primary { float r; float occupied; };\nstruct Other { half foreign; };',
    });
    const target = await fixture.search('Types.hlsl', 'float r', 'r', 'foreign');
    assert.equal(target.safe, true);
    assert.equal(target.conflict, false);
    assert.deepEqual(refs(target), [['Types.hlsl', 'r', true], ['Scene.shader', 'r', false]]);
    assert.equal(target.occurrences[1].start, fixture.sources.get(root + 'Scene.shader').indexOf('local.r') + 'local.'.length);
    assert.equal((await fixture.search('Types.hlsl', 'float r', 'r', 'occupied')).conflict, true);
    assert.equal((await fixture.search('Types.hlsl', 'float r', 'r', 'MACRO_NAME')).conflict, true);
});

test('shared vector swizzle and struct field are different binding identities', async () => {
    const fixture = project({
        'Both.shader': shader(
            shared('#include "Swizzle.hlsl"'),
            pass('#include "Field.hlsl"\nfloat Definite() { return payload.r; }'),
            pass('#include "Vector.hlsl"'),
        ),
        'Swizzle.hlsl': guarded('SWIZZLE_GUARD', 'float Shared() { return payload.r; }'),
        'Field.hlsl': 'struct Data { float r; };\nData payload;',
        'Vector.hlsl': 'float4 payload;',
    });
    const site = await fixture.search('Swizzle.hlsl', 'payload.r', 'r');
    const declaration = await fixture.search('Field.hlsl', 'float r', 'r', 'red');
    assert.deepEqual({site, safe: declaration.safe, occurrences: refs(declaration)}, {
        site: {ambiguous: true}, safe: false,
        occurrences: [['Field.hlsl', 'r', true], ['Both.shader', 'r', false]],
    });
});

test('ignores a member access hidden by a line-spliced comment', async () => {
    const fixture = project({
        'Compute.compute': [
            'struct Surface { float color; };',
            'float Read() { Surface local;',
            '  // comment continues \\',
            '  return local.color;',
            '  return 0;',
            '}',
        ].join('\n'),
    });
    const result = await fixture.search('Compute.compute', 'float color', 'color', 'updated');
    assert.equal(result.safe, true);
    assert.deepEqual(refs(result), [['Compute.compute', 'color', true]]);
});

test('checks a replacement against Compute kernel macros', async () => {
    const fixture = project({
        'Compute.compute': [
            '#pragma kernel Run FIELD_ALIAS=1',
            'struct Output { float color; };',
            '[numthreads(1,1,1)] void Run() { Output data; data.color = 1; }',
        ].join('\n'),
    });
    const result = await fixture.search('Compute.compute', 'float color', 'color', 'FIELD_ALIAS');
    assert.equal(result.safe, true);
    assert.equal(result.conflict, true);
});
