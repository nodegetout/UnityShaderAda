const assert = require('node:assert/strict');
const {test} = require('node:test');
const path = require('node:path');
const {readPassVariantGroups} = require('../out/variantPragmaIncludes');
const {shaderPasses} = require('../out/passContexts');

function repo(files) {
    const reads = [];
    const resolutions = [];
    return {
        reads, resolutions,
        read: async file => {
            reads.push(file);
            return files[file];
        },
        resolve: async (from, specifier) => {
            resolutions.push([from, specifier]);
            return path.posix.resolve(path.posix.dirname(from), specifier);
        },
    };
}

test('collects explicit pragmas in scoped roots and literal recursive includes with exact source offsets', async () => {
    const source = [
        'Shader "Fixture" {',
        ' HLSLINCLUDE',
        '    #pragma multi_compile _ ROOT_SHARED',
        '    #include_with_pragmas "sub/shared.hlsl"',
        ' ENDHLSL',
        ' SubShader {',
        '  Pass {',
        '   HLSLPROGRAM',
        '    #include "ordinary.hlsl"',
        '    #include_with_pragmas "sub/../sub/shared.hlsl"',
        '    #pragma shader_feature_local FIRST_PASS',
        '   ENDHLSL',
        '  }',
        '  Pass {',
        '   HLSLPROGRAM',
        '    #pragma shader_feature_local OTHER_PASS',
        '   ENDHLSL',
        '  }',
        ' }',
        '}',
    ].join('\n');
    const shared = [
        '/* 🎨 */',
        '#pragma shader_feature_local_fragment _ \\',
        '    INCLUDED',
        '#include_with_pragmas \\',
        '  "../nested.hlsl"',
        '#include "../also-ordinary.hlsl"',
    ].join('\r\n');
    const io = repo({
        '/Assets/sub/shared.hlsl': shared,
        '/Assets/nested.hlsl': '#pragma multi_compile ZERO ONE\n#include_with_pragmas "sub/shared.hlsl"',
        '/Assets/ordinary.hlsl': '#include_with_pragmas "never.hlsl"\n#pragma multi_compile HIDDEN REJECTED',
    });
    const [first] = shaderPasses('/Assets/Asset.shader', source);
    const result = await readPassVariantGroups(first, io.read, io.resolve);
    assert.deepEqual(result.groups.map(({keywords}) => keywords), [
        ['INCLUDED'], ['ZERO', 'ONE'], ['FIRST_PASS'], ['ROOT_SHARED'],
    ]);
    assert.equal(result.incomplete, false);
    assert.deepEqual(io.reads, ['/Assets/sub/shared.hlsl', '/Assets/nested.hlsl']);
    assert.equal(io.resolutions.some(([, specifier]) => specifier.includes('ordinary')), false);
    assert.deepEqual(result.locations.map(({file, offset, line}) => [file, offset, line]), [
        ['/Assets/sub/shared.hlsl', shared.indexOf('#pragma'), 1],
        ['/Assets/nested.hlsl', 0, 0],
        ['/Assets/Asset.shader', source.lastIndexOf('#pragma', source.indexOf('FIRST_PASS')), undefined],
        ['/Assets/Asset.shader', source.indexOf('#pragma'), undefined],
    ]);
});

test('skips ambiguous conditional includes and pragmas, macro paths, comments and strict outer guards', async () => {
    const source = [
        '#if FEATURE',
        '#include_with_pragmas "skip.hlsl"',
        '#elif OTHER',
        '#pragma multi_compile _ CONDITIONAL',
        '#else',
        '#include_with_pragmas "also-skip.hlsl"',
        '#endif',
        '#include_with_pragmas MACRO_PATH',
        '#include_with_pragmas "extra.hlsl" EXTRA',
        '/*',
        '#include_with_pragmas "comment.hlsl"',
        '*/',
        '// comment continued \\',
        '#include_with_pragmas "line-comment.hlsl"',
        '#include_with_pragmas "guard.hlsl" // allowed trailing comment',
        '#pragma shader_feature KEEP',
        '#pragma skip_variants UNCONDITIONAL_SKIP',
    ].join('\n');
    const io = repo({
        '/Assets/guard.hlsl': '#ifndef GUARD\n#define GUARD\n#pragma multi_compile _ MAYBE\n#endif',
    });
    const result = await readPassVariantGroups({file: '/Assets/Asset.shader', segments: [{text: source, offset: 0}]},
        io.read, io.resolve);
    assert.deepEqual(result.groups.map(group => group.keywords), [['KEEP']]);
    assert.deepEqual(io.resolutions.map(([, specifier]) => specifier), ['guard.hlsl']);
    assert.deepEqual(result.pragmaSources, ['#pragma shader_feature KEEP', '#pragma skip_variants UNCONDITIONAL_SKIP']);
    assert.equal(result.incomplete, true);
});

test('deduplicates resolved includes and groups, and keeps usable results when a read fails', async () => {
    const source = [
        '#include_with_pragmas "unavailable.hlsl"',
        '#include_with_pragmas "unavailable.hlsl"',
        '#include_with_pragmas "first.hlsl"',
        '#include_with_pragmas "one/../first.hlsl"',
        '#include_with_pragmas "second.hlsl"',
    ].join('\n');
    const io = repo({
        '/Assets/first.hlsl': '#pragma multi_compile A B',
        '/Assets/second.hlsl': '#pragma multi_compile B A',
    });
    const result = await readPassVariantGroups({file: '/Assets/Asset.shader', segments: [{text: source, offset: 0}]},
        io.read, io.resolve);
    assert.equal(result.incomplete, true);
    assert.deepEqual(io.reads, ['/Assets/unavailable.hlsl', '/Assets/first.hlsl', '/Assets/second.hlsl']);
    assert.deepEqual(result.groups.map(group => group.keywords), [['A', 'B']]);
    assert.equal(result.locations[0].file, '/Assets/first.hlsl');
});

test('bounds recursion and checks cancellation before reading resolved paths', async () => {
    let reads = 0;
    const pass = {file: '/0', segments: [{offset: 0, text: '#include_with_pragmas "next.hlsl"'}]};
    const result = await readPassVariantGroups(pass, async () => {
        reads++;
        return '#include_with_pragmas "next.hlsl"';
    }, async file => '/' + (Number(file.slice(1)) + 1));
    assert.equal(reads, 16);
    assert.equal(result.incomplete, true);

    let cancelled = false;
    const stopped = await readPassVariantGroups(pass, async () => assert.fail('Cancelled read'), async () => {
        cancelled = true;
        return '/resolved.hlsl';
    }, () => cancelled);
    assert.deepEqual(stopped, {groups: [], locations: [], pragmaSources: [], targetPragmas: [], conditionalCompilerIncludes: false,
        rendererPragmas: [], rendererOrderIncomplete: true, incomplete: true});
});

test('opts into nested project-owned ordinary and pragma-aware headers while ignoring missing or excluded headers', async () => {
    const source = [
        '#include "project.hlsl"',
        '#include "again/../project.hlsl"',
        '#include "UnityCG.cginc"',
        '#include "missing.cginc"',
        '#if UNKNOWN',
        '#include "conditional.hlsl"',
        '#endif',
        '#pragma multi_compile _ ROOT',
    ].join('\n');
    const pass = {file: '/Assets/Asset.shader', segments: [{offset: 0, text: source}]};
    const ordinary = [
        '#pragma multi_compile _ LEGACY',
        '#pragma skip_variants LEGACY_UNUSED',
        '#include_with_pragmas "special-child.hlsl"',
        '#include "ordinary-child.hlsl"',
        '#include "UnityCG.cginc"',
        '#include "nested-missing.cginc"',
    ].join('\n');
    const io = repo({
        '/Assets/project.hlsl': ordinary,
        '/Assets/special-child.hlsl': '#pragma multi_compile _ SPECIAL_CHILD',
        '/Assets/ordinary-child.hlsl': '#pragma multi_compile _ ORDINARY_CHILD',
    });
    const resolve = async (from, specifier) => {
        if (specifier === 'UnityCG.cginc') return '/Unity/CGIncludes/UnityCG.cginc';
        if (specifier.endsWith('missing.cginc')) return undefined;
        return io.resolve(from, specifier);
    };
    const withoutOptIn = await readPassVariantGroups(pass, io.read, resolve);
    assert.deepEqual(withoutOptIn.groups.map(group => group.keywords), [['ROOT']]);
    assert.deepEqual(io.resolutions, []);

    const result = await readPassVariantGroups(pass, io.read, resolve, undefined,
        {legacyOrdinaryInclude: file => file.startsWith('/Assets/')});
    assert.deepEqual(result.groups.map(group => group.keywords), [['LEGACY'], ['SPECIAL_CHILD'], ['ORDINARY_CHILD'], ['ROOT']]);
    assert.equal(result.incomplete, false);
    assert.deepEqual(io.reads, ['/Assets/project.hlsl', '/Assets/special-child.hlsl', '/Assets/ordinary-child.hlsl']);
    assert.deepEqual(result.locations[0], {groupId: result.groups[0].id, file: '/Assets/project.hlsl', offset: 0, line: 0});
    assert.ok(result.pragmaSources.includes('#pragma skip_variants LEGACY_UNUSED'));
});

test('deduplicates across both eligible edge kinds and reports missing pragma-aware descendants', async () => {
    const pass = {file: '/Assets/Asset.shader', segments: [{offset: 0, text:
        '#include "both.hlsl"\n#include_with_pragmas "both.hlsl"'}]};
    const io = repo({
        '/Assets/both.hlsl': '#pragma multi_compile _ BOTH\n#include_with_pragmas "child.hlsl"\n#include "plain.hlsl"',
        '/Assets/child.hlsl': '#pragma multi_compile _ CHILD\n#include_with_pragmas "both.hlsl"\n#include_with_pragmas "missing.hlsl"',
        '/Assets/plain.hlsl': '#pragma multi_compile _ NO',
    });
    const result = await readPassVariantGroups(pass, io.read, io.resolve, undefined, {legacyOrdinaryInclude: () => true});
    assert.equal(result.incomplete, true);
    assert.deepEqual(io.reads, ['/Assets/both.hlsl', '/Assets/child.hlsl', '/Assets/missing.hlsl', '/Assets/plain.hlsl']);
    assert.deepEqual(result.groups.map(group => group.keywords), [['BOTH'], ['CHILD'], ['NO']]);
    assert.deepEqual(result.pragmaSources, ['#pragma multi_compile _ BOTH', '#pragma multi_compile _ CHILD', '#pragma multi_compile _ NO']);
});
