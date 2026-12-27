const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {agreedVariantIssues} = require('../out/hlslVariantDiagnostics');
const {shaderPasses} = require('../out/passContexts');
const {analyzeVariant} = require('../out/variantAnalysis');
const {variantArgumentContexts} = require('../out/variantArgumentDiagnostics');

const folder = path.resolve('fixture');
const root = path.join(folder, 'Example.shader');

function shader(...lines) {
    return ['Shader "Fixture/Arity" { SubShader { Pass {', '// 🎨 UTF-16 prefix', 'HLSLPROGRAM',
        ...lines, 'ENDHLSL', '} } }'].join('\r\n');
}

async function evaluate(source, files = {}, options = {}) {
    const query = options.query ? path.resolve(folder, options.query) : root;
    const snapshots = new Map([[root, source], ...Object.entries(files).map(([file, text]) => [path.join(folder, file), text])]);
    const [pass] = shaderPasses(root, source);
    const original = snapshots.get(query);
    const scope = query === root ? pass.segments[0] : {offset: 0, text: original};
    const analysis = await analyzeVariant(pass, query, scope.offset, new Map(options.macros ?? []),
        async name => snapshots.get(name),
        async (from, specifier) => {
            const resolved = path.resolve(path.dirname(from), specifier);
            return snapshots.has(resolved) ? resolved : undefined;
        }, () => false);
    return {query, original, scope, analysis, contexts: variantArgumentContexts(analysis, query, original, scope)};
}

function ranges(issues, text) {
    return issues.map(({start, end}) => [text.slice(start, end), start, end]);
}

test('counts proven conditional arguments and withholds a call that crosses an unknown branch', async () => {
    const source = shader('float Test(float input) {', '    return abs(input', '#if EXTRA', '        , input',
        '#endif', '    );', '}');
    const enabled = await evaluate(source, {}, {macros: [['EXTRA', '1']]});
    const disabled = await evaluate(source);
    const start = source.indexOf('abs');
    assert.deepEqual(ranges(enabled.contexts[0].issues, source), [['abs', start, start + 3]]);
    assert.match(enabled.contexts[0].issues[0].message, /abs/);
    assert.deepEqual(disabled.contexts[0].issues, []);

    const unknown = source.replace('#if EXTRA', '#if SHADER_API_METAL')
        .replace('    );', '    ) + frac(input, input);');
    const maybe = await evaluate(unknown);
    const outside = unknown.indexOf('frac');
    assert.equal(maybe.analysis.complete, true);
    assert.deepEqual(ranges(maybe.contexts[0].issues, unknown), [['frac', outside, outside + 'frac'.length]]);
});

test('keeps separate call arity votes across physical copies of an include', async () => {
    const source = shader('#define EXTRA 1', '#include "Arity.hlsl"', '#undef EXTRA', '#include "Arity.hlsl"');
    const include = ['// 🎨', 'float Test(float input) { return abs(input', '#if EXTRA',
        ', input', '#endif', '); }'].join('\r\n');
    const {contexts} = await evaluate(source, {'Arity.hlsl': include}, {query: 'Arity.hlsl'});
    assert.equal(contexts.length, 2);
    const start = include.indexOf('abs');
    assert.deepEqual(ranges(contexts[0].issues, include), [['abs', start, start + 3]]);
    assert.deepEqual(contexts[1].issues, []);
    assert.deepEqual(agreedVariantIssues(contexts, issue => `${issue.start}/${issue.end}/${issue.message}`), []);
});

test('allows a visible overload from an ordinary include without suppressing a separate intrinsic', async () => {
    const source = shader('#include "Overloads.hlsl"', 'float Test(float x) { return abs(x, x) + frac(x, x); }');
    const {contexts} = await evaluate(source, {'Overloads.hlsl': 'float abs(float a, float b) { return a + b; }'});
    const start = source.indexOf('frac');
    assert.deepEqual(ranges(contexts[0].issues, source), [['frac', start, start + 'frac'.length]]);
});

test('defers macro-renamed, macro-wrapped, and expanded argument calls but retains an independent warning', async () => {
    const source = shader('#define abs CUSTOM_ABS', '#define PAIR 0, 1', '#define DISCARD(x) 0',
        'float Test(float x) {',
        '    float a = abs(x, x);',
        '    float b = clamp(x, PAIR);',
        '    float c = DISCARD(normalize(x, x));',
        '    return frac(a, b) + c;',
        '}');
    const {contexts} = await evaluate(source);
    const start = source.indexOf('frac');
    assert.deepEqual(ranges(contexts[0].issues, source), [['frac', start, start + 'frac'.length]]);
});

test('defers to static behavior if the analysis is stale, incomplete, or absent', async () => {
    const source = shader('float Test(float x) { return abs(x, x); }');
    const {query, original, scope, analysis, contexts} = await evaluate(source);
    assert.equal(contexts[0].issues.length, 1);
    const stale = original.replace('abs', 'frac');
    assert.equal(variantArgumentContexts(analysis, query, stale, scope), undefined);
    assert.equal(variantArgumentContexts(undefined, query, original, scope), undefined);
    const broken = await evaluate(shader('#include "Absent.hlsl"', 'float Test(float x) { return abs(x, x); }'));
    assert.equal(broken.analysis.complete, false);
    assert.equal(broken.contexts, undefined);
});

test('withholds arity conclusions when an active top-level macro could generate an overload', async () => {
    const source = shader('#define DECLARE(name) float name(float x, float y) { return x + y; }',
        '#if USER_OVERLOADS', 'DECLARE(abs)', '#endif',
        'float Test(float x) { return abs(x, x); }');
    const unexpanded = await evaluate(source);
    const start = source.indexOf('abs(x');
    assert.deepEqual(ranges(unexpanded.contexts[0].issues, source), [['abs', start, start + 3]]);
    const expanded = await evaluate(source, {}, {macros: [['USER_OVERLOADS', '1']]});
    assert.equal(expanded.analysis.complete, true);
    assert.deepEqual(expanded.contexts[0].issues, []);
});
