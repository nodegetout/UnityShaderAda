const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {hlslLocalDiagnostics} = require('../out/hlslUnusedLocals');
const {hlslVariantDiagnostics} = require('../out/hlslVariantDiagnostics');
const {hlslPrograms} = require('../out/hlslFunctionIndex');
const {analyzeVariant} = require('../out/variantAnalysis');
const {readVariantPragmas} = require('../out/variantGroups');
const {unknownMacro} = require('../out/preprocessor');

const root = path.resolve('fixtures', 'Assets');
const compute = path.join(root, 'Flow.compute');
const shader = path.join(root, 'Flow.shader');
const include = path.join(root, 'Shared.hlsl');
const empty = {locals: [], assignments: []};

async function analyze(source, file = compute, options = {}) {
    const files = new Map([[file, source], ...(options.files ?? [])]);
    const pass = hlslPrograms(file, source)[options.pass ?? 0];
    const query = options.query ?? file;
    const resolutions = [];
    const analysis = await analyzeVariant(pass, query, options.cursor ?? 0, new Map(options.macros),
        async target => files.get(target), async (from, name) => {
            resolutions.push([from, name]);
            const candidate = path.resolve(path.dirname(from), name);
            return files.has(candidate) ? candidate : undefined;
        }, () => false, options.environment);
    const original = files.get(query);
    const scope = query === file ? pass.segments[0] : {text: original, offset: 0};
    const invariant = hlslLocalDiagnostics(scope);
    const diagnostics = hlslVariantDiagnostics(analysis, query, original, scope, invariant);
    return {analysis, diagnostics, invariant, resolutions, scope};
}

function names(result) {
    return [...result.locals, ...result.assignments].map(({name}) => name);
}

test('keeps Pass macro environments separate while preserving exact CRLF and UTF-16 issue spans', async () => {
    const body = ['#include "Shared.hlsl"', 'ENDHLSL', '}'];
    const source = [
        'Shader "Flow" { SubShader {',
        'Pass { Name "A"', 'HLSLPROGRAM', '#define KEEP 1', ...body,
        'Pass { Name "B"', 'HLSLPROGRAM', '#define KEEP 0', ...body,
        '} }',
    ].join('\r\n');
    const shared = [
        '// 🎨',
        'float Run() {',
        '    float first = 2;',
        '    float second = 3;',
        '#if KEEP',
        '    return first;',
        '#else',
        '    return second;',
        '#endif',
        '}',
    ].join('\r\n');
    const issue = name => {
        const start = shared.indexOf(name);
        return {name, start, end: start + name.length, assigned:false};
    };
    const options = {files: [[include, shared]], query: include};
    const a = await analyze(source, shader, {...options, pass: 0, cursor: shared.indexOf('float first')});
    const b = await analyze(source, shader, {...options, pass: 1, cursor: shared.indexOf('float first')});
    assert.equal(a.analysis.active.cursorMacros.get('KEEP'), '1');
    assert.equal(b.analysis.active.cursorMacros.get('KEEP'), '0');
    assert.deepEqual(a.diagnostics, {locals: [issue('second')], assignments: []});
    assert.deepEqual(b.diagnostics, {locals: [issue('first')], assignments: []});
    assert.deepEqual(a.invariant, empty);
    assert.deepEqual(b.invariant, empty);
});

test('suppresses conditionally uncertain functions but still reports independent definite functions', async () => {
    const source = [
        'float WithCondition() {',
        '    float mayRead = 1;',
        '#if SHADER_API_METAL',
        '    return mayRead;',
        '#else',
        '    float activeOther = 0;',
        '#endif',
        '    return 0;',
        '}',
        'float Definite() {',
        '    float unusedDefinite = 0;',
        '    return 0;',
        '}',
    ].join('\n');
    const automatic = await analyze(source);
    assert.equal(automatic.analysis.complete, true);
    assert.ok(automatic.analysis.active.uncertain.length > 0);
    assert.deepEqual(names(automatic.diagnostics), ['unusedDefinite']);
    assert.ok(automatic.diagnostics.locals[0].removal);
    const metal = await analyze(source, compute, {environment: {graphicsApi: 'metal'}});
    assert.deepEqual(names(metal.diagnostics), ['unusedDefinite']);
    const vulkan = await analyze(source, compute, {environment: {graphicsApi: 'vulkan'}});
    assert.deepEqual(names(vulkan.diagnostics), ['mayRead', 'activeOther', 'unusedDefinite']);
    assert.ok(vulkan.diagnostics.locals.slice(0, 2).every(issue => issue.removal === undefined));
});

test('withholds evaluated diagnostics for active missing, dynamic and uncertain includes or malformed branches', async () => {
    const body = '\nfloat Run() { float local; return 0; }';
    const existing = [[include, '#define AVAILABLE 1']];
    for (const prefix of [
        '#include "Missing.hlsl"',
        '#include LOCATION',
        '#include_with_pragmas UNRESOLVED_PATH',
        '#if SHADER_API_METAL\n#include "Shared.hlsl"\n#endif',
        '#if 1\n#else\n#else\n#endif',
        '#if 1',
        '#endif',
    ]) {
        const result = await analyze(prefix + body, compute, {files: existing});
        assert.equal(result.analysis.complete, false, prefix);
        assert.equal(result.diagnostics, undefined, prefix);
    }
    const inactive = await analyze('#if 0\n#include "Missing.hlsl"\n#include LOCATION\n#endif' + body);
    assert.equal(inactive.analysis.complete, true);
    assert.deepEqual(inactive.resolutions, []);
    assert.deepEqual(names(inactive.diagnostics), ['local']);
    const known = await analyze('#if SHADER_API_METAL\n#include "Shared.hlsl"\n#endif' + body,
        compute, {files: existing, environment: {graphicsApi: 'metal'}});
    assert.equal(known.analysis.complete, true);
    assert.deepEqual(known.resolutions, [[compute, 'Shared.hlsl']]);
});

test('seals edits to the invariant proof, including across macro changes and continued trivia', async () => {
    const source = [
        '// 🎨 first source line',
        '#define KNOWN 1',
        '#undef KNOWN',
        'float MacroSpelling() {',
        '    float KNOWN = 1;',
        '    return 0;',
        '}',
        'float VariantAssignment() {',
        '    float value = 1;',
        '#if defined(OPTIONAL)',
        '    value = 2;',
        '#endif',
        '    return value;',
        '}',
        'float StaticAssignment() {',
        '    float stable = 3;',
        '    stable = 4;',
        '    // hidden declaration \\',
        '    float phantom;',
        '    return stable;',
        '}',
    ].join('\r\n');
    const result = await analyze(source, compute, {macros: [['OPTIONAL', '1']]});
    assert.equal(result.analysis.macroNames.has('KNOWN'), true);
    assert.deepEqual(result.diagnostics.locals, []);
    const value = source.indexOf('value = 1');
    assert.deepEqual(result.diagnostics.assignments[0], {
        name: 'value', start: value, end: value + 'value'.length, kind: 'initializer',
    });
    assert.deepEqual(result.diagnostics.assignments[1], result.invariant.assignments[0]);
    assert.ok(result.invariant.assignments[0].removal);
    assert.equal(hlslVariantDiagnostics(result.analysis, compute, source + '\n', result.scope, result.invariant), undefined);
});

test('intersects repeated physical include contexts, ignoring only physically inactive sites', async () => {
    const source = [
        '#define USED 0', '#define DECLARE 0', '#include "Shared.hlsl"',
        '#undef USED', '#undef DECLARE', '#define USED 1', '#define DECLARE 1', '#include "Shared.hlsl"',
    ].join('\n');
    const shared = [
        'float Run() {',
        '    float maybeUsed = 2;',
        '#if DECLARE',
        '    float onlyInSecond = 3;',
        '#endif',
        '    float common = 4;',
        '#if USED',
        '    return maybeUsed;',
        '#endif',
        '    return 0;',
        '}',
    ].join('\n');
    const result = await analyze(source, compute, {files: [[include, shared]], query: include});
    assert.equal(result.analysis.complete, true);
    const copies = result.analysis.sources.filter(source => source.file === include);
    assert.equal(copies.length, 2);
    assert.ok(copies[0].inactive.some(range => shared.slice(range.start, range.end).includes('onlyInSecond')));
    assert.deepEqual(names(result.diagnostics), ['onlyInSecond', 'common']);
    assert.ok(result.diagnostics.locals.every(issue => issue.removal === undefined));
});

test('guarded repeated includes do not veto diagnostics from their only active copy', async () => {
    const source = '#include "Shared.hlsl"\n#include "Shared.hlsl"\n';
    const shared = '#ifndef SHARED_GUARD\n#define SHARED_GUARD\nfloat Run() { float unused; return 0; }\n#endif\n';
    const result = await analyze(source, compute, {files: [[include, shared]], query: include});
    assert.equal(result.analysis.complete, true);
    const copies = result.analysis.sources.filter(source => source.file === include);
    const start = shared.indexOf('unused');
    assert.equal(copies.length, 2);
    assert.equal(copies[0].inactive.length, 0);
    assert.ok(copies[1].inactive.some(range => range.start <= start && start < range.end));
    assert.deepEqual(names(result.diagnostics), ['unused']);
});

test('seeds implicit pragma keywords as unknown and honors unconditional variant skips', async () => {
    const source = [
        '#pragma multi_compile_fog',
        '#pragma multi_compile_instancing',
        '#pragma multi_compile _ EXPLICIT',
        '#pragma skip_variants FOG_EXP INSTANCING_ON',
        '#if MAYBE',
        '#pragma skip_variants FOG_EXP2',
        '#endif',
        'float Run() {',
        '    float useOnlyWithFog = 1;',
        '#ifdef FOG_LINEAR',
        '    return useOnlyWithFog;',
        '#else',
        '    return 0;',
        '#endif',
        '}',
    ].join('\n');
    const {groups, implicitKeywords, skippedKeywords} = readVariantPragmas([source]);
    assert.deepEqual(groups.map(group => group.keywords), [['EXPLICIT']]);
    assert.deepEqual(skippedKeywords, ['FOG_EXP', 'INSTANCING_ON']);
    assert.deepEqual(implicitKeywords, ['FOG_EXP2', 'FOG_LINEAR', 'PROCEDURAL_ON']);
    const context = await analyze(source, compute, {
        macros: implicitKeywords.map(keyword => [keyword, unknownMacro]), cursor: source.indexOf('float Run'),
    });
    assert.equal(context.analysis.complete, true);
    assert.equal(context.analysis.active.cursorMacros.get('FOG_LINEAR'), unknownMacro);
    assert.equal(context.analysis.active.cursorMacros.has('FOG_EXP'), false);
    assert.ok(context.analysis.active.uncertain.length);
    assert.deepEqual(context.diagnostics, empty);
});

test('keeps the project color-space macro unknown unless supplied explicitly', async () => {
    const source = [
        'float Run() {',
        '    float usedInGamma = 1;',
        '#ifdef UNITY_COLORSPACE_GAMMA',
        '    return usedInGamma;',
        '#else',
        '    return 0;',
        '#endif',
        '}',
    ].join('\n');
    const metal = {environment: {graphicsApi: 'metal'}, cursor: source.indexOf('return usedInGamma')};
    const automatic = await analyze(source, compute, metal);
    assert.equal(automatic.analysis.complete, true);
    assert.equal(automatic.analysis.active.cursorMacros.get('UNITY_COLORSPACE_GAMMA'), unknownMacro);
    assert.ok(automatic.analysis.active.uncertain.length);
    assert.deepEqual(automatic.diagnostics, empty);

    const gamma = await analyze(source, compute, {...metal, macros: [['UNITY_COLORSPACE_GAMMA', '1']]});
    assert.equal(gamma.analysis.active.cursorMacros.get('UNITY_COLORSPACE_GAMMA'), '1');
    assert.equal(gamma.analysis.active.uncertain.length, 0);
    assert.deepEqual(gamma.diagnostics, empty);
});
