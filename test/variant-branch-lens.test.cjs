const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {shaderPasses} = require('../out/passContexts');
const {analyzePreprocessor, unknownMacro} = require('../out/preprocessor');
const {analyzeVariant, inactiveVariantDirectives} = require('../out/variantAnalysis');

function masked(text) {
    return text.replace(/[^\r\n]/g, ' ');
}

test('anchors inactive #if, #elif, and #else alternatives at their real hashes', async () => {
    const lines = [
        '// 🎨 #if 0',
        '/* #if 1 */ \t#if 0',
        'float first;',
        '#elif 1',
        'float chosen;',
        '  #elif 1 /* already selected */',
        'float skippedElif;',
        '\t#else /* already selected */',
        'float skippedElse;',
        '#endif'
    ];
    const source = lines.join('\r\n');
    const result = await analyzePreprocessor(source, new Map());
    assert.deepEqual(result.inactiveDirectives, [
        source.indexOf('#if 0', source.indexOf('*/')),
        source.indexOf('#elif 1 /*'),
        source.indexOf('#else')
    ]);
    assert.deepEqual(result.inactive.map(range => source.slice(range.start, range.end)),
        ['float first;\r\n', 'float skippedElif;\r\n', 'float skippedElse;\r\n']);
    const visible = new Set([0, 4]);
    assert.equal(result.text, lines.map((line, index) => visible.has(index) ? line : masked(line)).join('\r\n'));
    assert.equal(result.text.length, source.length);
    assert.equal(result.complete, true);
});

test('only marks the outermost definitely inactive directive and keeps unknown alternatives visible', async () => {
    const source = [
        '#if PLATFORM',
        '# if 0',
        'float internallyInactive;',
        '# else',
        'float maybePlatform;',
        '# endif',
        '#elif 0',
        'float neverPlatform;',
        '#else',
        'float maybeFallback;',
        '#endif',
        '#ifndef ENABLED',
        '# if 0',
        'float nestedIf;',
        '# elif 1',
        'float nestedElif;',
        '# else',
        'float nestedElse;',
        '# endif',
        '#endif',
        '#ifdef MISSING',
        'float missing;',
        '#endif'
    ].join('\n');
    const result = await analyzePreprocessor(source, new Map([['PLATFORM', unknownMacro], ['ENABLED', '1']]));
    assert.deepEqual(result.inactiveDirectives, [
        source.indexOf('#elif 0'), source.indexOf('#ifndef ENABLED'), source.indexOf('#ifdef MISSING')
    ]);
    assert.match(result.text, /float maybePlatform;/);
    assert.match(result.text, /float maybeFallback;/);
    const inactive = result.inactive.map(range => source.slice(range.start, range.end)).join('');
    assert.match(inactive, /float internallyInactive;/);
    assert.match(inactive, /float nestedElif;/);
    assert.doesNotMatch(result.text, /internallyInactive|neverPlatform|nestedIf|nestedElif|nestedElse|float missing/);
});

test('projects shared and active program markers to ShaderLab offsets and keeps include offsets local', async () => {
    const base = path.resolve('fixture');
    const file = path.join(base, 'Branches.shader');
    const header = path.join(base, 'BranchDetail.hlsl');
    const shader = [
        'Shader "Fixtures/Branches" {',
        '// 🎨',
        '  HLSLINCLUDE',
        '    #if SHARED_ENABLE',
        '    float sharedValue;',
        '    #else /* shared fallback */',
        '    float sharedFallback;',
        '    #endif',
        '  ENDHLSL',
        '  SubShader {',
        '    Pass { Name "A"',
        '      HLSLPROGRAM',
        '      #define INCLUDE_SWITCH 1',
        '      #include "BranchDetail.hlsl"',
        '      #if LOCAL_ENABLE',
        '      float localValue;',
        '      #else /* local A */',
        '      float fallbackA;',
        '      #endif',
        '      ENDHLSL',
        '    }',
        '    Pass { Name "B"',
        '      HLSLPROGRAM',
        '      #include "BranchDetail.hlsl"',
        '      #if LOCAL_DISABLE',
        '      float localValueB;',
        '      #else /* local B */',
        '      float fallbackB;',
        '      #endif',
        '      ENDHLSL',
        '    }',
        '  }',
        '}'
    ].join('\r\n');
    const include = ['// 🎨', '/* #if 0 */ #if INCLUDE_SWITCH', 'float includeOn;',
        '#else /* header fallback */', 'float includeOff;', '#endif'].join('\r\n');
    const files = new Map([[file, shader], [header, include]]);
    const [passA, passB] = shaderPasses(file, shader);
    const analyze = (pass, query) => analyzeVariant(pass, query, 0, new Map([['SHARED_ENABLE', '1'], ['LOCAL_ENABLE', '1']]),
        async target => files.get(target), async (from, specifier) => path.resolve(path.dirname(from), specifier), () => false);

    const outer = await analyze(passA, file);
    assert.equal(outer.complete, true);
    assert.deepEqual(outer.active.inactiveDirectives,
        [shader.indexOf('#else /* shared fallback'), shader.indexOf('#else /* local A')]);
    assert.deepEqual(outer.active.inactive.map(range => shader.slice(range.start, range.end).trim()),
        ['float sharedFallback;', 'float fallbackA;']);
    assert.equal(outer.active.segments.length, 2);
    assert.match(outer.active.segments[0].text, /float localValue;/);
    assert.match(outer.active.segments[1].text, /float sharedValue;/);

    const includedA = await analyze(passA, header);
    assert.deepEqual(includedA.active.inactiveDirectives, [include.indexOf('#else')]);
    assert.match(includedA.active.segments[0].text, /float includeOn;/);
    const includedB = await analyze(passB, header);
    assert.deepEqual(includedB.active.inactiveDirectives, [include.indexOf('#if INCLUDE_SWITCH')]);
    assert.match(includedB.active.segments[0].text, /float includeOff;/);
    assert.doesNotMatch(includedB.active.segments[0].text, /float includeOn;/);

    const outerB = await analyze(passB, file);
    assert.deepEqual(outerB.active.inactiveDirectives,
        [shader.indexOf('#else /* shared fallback'), shader.indexOf('#if LOCAL_DISABLE')]);
});

test('only reports branch anchors inactive across repeated instances of the same include', async () => {
    const root = path.resolve('fixture', 'Main.compute');
    const header = path.resolve('fixture', 'Shared.hlsl');
    const shader = '#define FEATURE 1\n#include "Shared.hlsl"\n#undef FEATURE\n#include "Shared.hlsl"\n';
    const include = '#if FEATURE\nfloat enabled;\n#else\nfloat disabled;\n#endif\n';
    const files = new Map([[root, shader], [header, include]]);
    const analysis = await analyzeVariant({file: root, segments: [{offset: 0, text: shader}]}, header, 0, new Map(),
        async file => files.get(file), async (from, specifier) => path.resolve(path.dirname(from), specifier), () => false);
    assert.equal(analysis.complete, true);
    assert.deepEqual(analysis.sources.filter(source => source.file === header).map(source => source.inactiveDirectives),
        [[include.indexOf('#else')], [include.indexOf('#if FEATURE')]]);
    assert.deepEqual(inactiveVariantDirectives(analysis), []);
});

test('keeps a genuine inactive branch hint when a later include is skipped by its guard', async () => {
    const root = path.resolve('fixture', 'Main.compute');
    const header = path.resolve('fixture', 'Guarded.hlsl');
    const shader = '#include "Guarded.hlsl"\n#define FEATURE 1\n#include "Guarded.hlsl"\n';
    const include = [
        '#ifndef GUARDED_INCLUDED', '#define GUARDED_INCLUDED', '#if FEATURE',
        'float enabled;', '#else', 'float disabled;', '#endif', '#endif'
    ].join('\n');
    const files = new Map([[root, shader], [header, include]]);
    const analysis = await analyzeVariant({file: root, segments: [{offset: 0, text: shader}]}, header, 0, new Map(),
        async file => files.get(file), async (from, specifier) => path.resolve(path.dirname(from), specifier), () => false);
    const [first, skipped] = analysis.sources.filter(source => source.file === header);
    assert.equal(analysis.complete, true);
    assert.deepEqual(first.inactiveDirectives, [include.indexOf('#if FEATURE')]);
    assert.deepEqual(skipped.inactiveDirectives, [include.indexOf('#ifndef GUARDED_INCLUDED')]);
    assert.deepEqual(inactiveVariantDirectives(analysis), [include.indexOf('#if FEATURE')]);
});
