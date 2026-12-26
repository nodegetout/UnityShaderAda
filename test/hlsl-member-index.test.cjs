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

test('keeps parameters, block variables and for initializers separate from method field occurrences', async () => {
    const text = [
        '// 🎨 UTF-16 fixture',
        'struct Surface {',
        '    float tone;',
        '    float Parameter(float tone) { return tone + this.tone; }',
        '    float Local() {',
        '        float outer = tone;',
        '        { float tone = 2; outer += tone; }',
        '        outer += (tone);',
        '        for (int tone = 0; tone < 3; tone++) { outer += tone * 2; }',
        '        return tone;',
        '    }',
        '};',
        'void Use() { Surface value; value.tone = 1; }',
    ].join('\r\n');
    const fixture = project({'Surface.compute': text});
    const siteOffset = (needle, name = 'tone') => text.indexOf(needle) + needle.lastIndexOf(name);
    const def = await fixture.search('Surface.compute', 'float tone;', 'tone', 'hue');
    assert.equal(def.safe, true);
    assert.equal(def.conflict, false);
    assert.deepEqual(def.occurrences.map(site => site.start).sort((a, b) => a - b), [
        'float tone;', 'this.tone', 'outer = tone', 'outer += (tone)', 'return tone;', 'value.tone',
    ].map(needle => siteOffset(needle)));
    for (const needle of ['float tone)', 'return tone + ', 'float tone = 2', 'outer += tone; }',
        'int tone = 0', 'tone < 3', 'tone++', 'tone * 2']) {
        assert.equal(hlslFieldSelection({text, offset:0}, siteOffset(needle) + 1), undefined, needle);
    }
    const selected = await fixture.search('Surface.compute', 'outer += (tone)', 'tone');
    assert.equal(selected.occurrences[0].start, siteOffset('float tone;'));
});

test('indexes explicit this and implicit nested roots inside struct methods', async () => {
    const text = [
        'struct Child { float intensity; };',
        'struct Other { float intensity; };',
        'struct Frame {',
        '    Child lights[2];',
        '    float Use(Other lights) { return this.lights[1].intensity + lights.intensity; }',
        '    float Nested() { return lights[0].intensity; }',
        '};',
    ].join('\n');
    const fixture = project({'Frame.compute': text});
    const find = needle => text.indexOf(needle) + needle.lastIndexOf('intensity');
    const result = await fixture.search('Frame.compute', 'lights[0].intensity', 'intensity', 'strength');
    assert.equal(result.safe, true);
    assert.equal(result.conflict, false);
    assert.deepEqual(result.occurrences.map(site => site.start).sort((a, b) => a - b), [
        find('float intensity;'), find('this.lights[1].intensity'), find('lights[0].intensity'),
    ]);
    const root = await fixture.search('Frame.compute', 'lights[0].intensity', 'lights', 'emitters');
    assert.equal(root.safe, true);
    assert.deepEqual(root.occurrences.map(site => site.start).sort((a, b) => a - b), [
        'Child lights', 'this.lights', 'return lights[0]',
    ].map(needle => text.indexOf(needle) + needle.indexOf('lights')));
});

test('rejects method names and names that could capture an unqualified reference on rename', async () => {
    const text = [
        'float globalValue;',
        'float unusedGlobal;',
        'float staticGlobal;',
        'struct Surface {',
        '    float tone;',
        '    float Read(float parameter) {',
        '        float local = globalValue;',
        '        return tone + local + parameter;',
        '    }',
        '    static float ReadStatic() { return staticGlobal; }',
        '};',
    ].join('\n');
    const fixture = project({'Surface.compute': text});
    for (const name of ['Read', 'parameter', 'local', 'globalValue', 'staticGlobal']) {
        const result = await fixture.search('Surface.compute', 'float tone;', 'tone', name);
        assert.equal(result.safe, true, name);
        assert.equal(result.conflict, true, name);
    }
    const fresh = await fixture.search('Surface.compute', 'float tone;', 'tone', 'unusedGlobal');
    assert.equal(fresh.safe, true);
    assert.equal(fresh.conflict, false);
});

test('blocks partial rename for macro-injected or unsupported method bodies', async () => {
    const variants = [
        ['#define INJECT() return tone;', 'float Read() { INJECT() }'],
        ['#define DECLARE_MEMBER float tone;', 'DECLARE_MEMBER'],
        ['', 'float Unsupported(float value);'],
        ['', 'float WithDirective() {\n#if MODE\nreturn tone;\n#endif\nreturn 0; }'],
        ['', 'float WithSwitch(int value) { switch(value) { default: return tone; } }'],
    ];
    for (const [macro, member] of variants) {
        const text = [macro, 'struct Surface {', 'float tone;', member, '};'].join('\n');
        const fixture = project({'Surface.compute': text});
        const result = await fixture.search('Surface.compute', '\nfloat tone;', 'tone', 'hue');
        assert.equal(result.safe, false, member);
    }
});

test('does not omit a potentially active method use and allow a partial field rename', async () => {
    const text = [
        'struct Surface {',
        '    float tone;',
        '#if FEATURE',
        '    float Conditional() { return tone; }',
        '#endif',
        '    float Unconditional() { return this.tone; }',
        '};',
    ].join('\n');
    const fixture = project({'Surface.compute': text});
    const result = await fixture.search('Surface.compute', 'float tone;', 'tone', 'hue');
    assert.deepEqual({safe: result.safe, fields: refs(result)}, {
        safe:false, fields:[['Surface.compute', 'tone', true], ['Surface.compute', 'tone', false]],
    });
});

test('does not bind a conditional method receiver to a same-named global', async () => {
    const text = [
        'struct Outer { float tone; };',
        'struct Inner { half tone; };',
        'Outer value;',
        'struct Surface {',
        '    Inner value;',
        '#if FEATURE',
        '    float Read() { return value.tone; }',
        '#endif',
        '};',
        'float Proven() { return value.tone; }',
    ].join('\n');
    const fixture = project({'Surface.compute': text});
    const reference = await fixture.search('Surface.compute', 'Read() { return value.tone', 'tone');
    assert.deepEqual(reference, {ambiguous:true});
    const declaration = await fixture.search('Surface.compute', 'float tone;', 'tone', 'hue');
    assert.equal(declaration.safe, false);
    assert.deepEqual(refs(declaration), [['Surface.compute', 'tone', true], ['Surface.compute', 'tone', false]]);
    assert.equal(declaration.occurrences[1].start, text.lastIndexOf('tone'));
});
