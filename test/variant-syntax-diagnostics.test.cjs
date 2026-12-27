const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {shaderPasses} = require('../out/passContexts');
const {shaderDelimiterIssues} = require('../out/shaderDelimiterDiagnostics');
const {analyzeVariant} = require('../out/variantAnalysis');
const {inactiveInAllSyntaxCopies, variantDelimiterIssues, variantSyntaxCopies} = require('../out/variantSyntaxDiagnostics');

const root = path.resolve('fixture', 'Variants.compute');
const header = path.resolve('fixture', 'Shared.hlsl');

function occurrence(file, originalText, segment, inactive = [], uncertain = []) {
    return {file, originalText, segments: [segment], inactive, uncertain, inactiveDirectives: [], nestedInactiveDirectives: []};
}

function analysis(sources, complete = true) {
    return {active: sources[0], sources, complete, macroNames: new Set()};
}

async function includedTwice(text) {
    const program = '#define FLAG 1\n#include "Shared.hlsl"\n#undef FLAG\n#include "Shared.hlsl"\n';
    const result = await analyzeVariant({file: root, segments: [{offset: 0, text: program}]}, header, 0, new Map(),
        async file => file === root ? program : file === header ? text : undefined,
        async (_file, specifier) => specifier === 'Shared.hlsl' ? header : undefined, () => false);
    assert.equal(result.complete, true);
    return result;
}

test('projects variant-only delimiters through CRLF and an absolute UTF-16 scope offset', () => {
    const prefix = '// 🎨 shared file prefix\r\n';
    const text = '#if FLAG\r\n(\r\n#else\r\n[\r\n#endif\r\n1);\r\n';
    const original = prefix + text;
    const scope = {offset: prefix.length, text};
    assert.deepEqual(shaderDelimiterIssues(text, false), []);
    const disabled = {offset: scope.offset, text: text
        .replace('#if FLAG', '        ').replace('(', ' ').replace('#else', '     ').replace('#endif', '      ')};
    const source = occurrence(root, original, disabled);
    const copies = variantSyntaxCopies(analysis([source]), root, original, scope);
    assert.equal(copies.length, 1);
    const issues = variantDelimiterIssues(copies);
    const closing = original.indexOf(')');
    assert.ok(issues.some(issue => issue.start === closing && issue.end === closing + 1 && issue.kind === 'mismatched'));
    const opening = original.indexOf('[');
    assert.ok(issues.some(issue => issue.start === opening && issue.end === opening + 1 && issue.kind === 'unclosed'));
    assert.ok(issues.every(issue => issue.start >= scope.offset));
    const enabled = {offset: scope.offset, text: text
        .replace('#if FLAG', '        ').replace('[', ' ').replace('#else', '     ').replace('#endif', '      ')};
    assert.deepEqual(variantDelimiterIssues(variantSyntaxCopies(analysis([occurrence(root, original, enabled)]),
        root, original, scope)), []);
});

test('requires agreement across repeated includes, ignoring a copy only for an inactive token', async () => {
    const text = [
        '#if FLAG',
        'float activeInFirst = (1];',
        'float open = (',
        '#else',
        'float open = [',
        '#endif',
        '2);',
        '#if 0',
        'float dead = (3];',
        '#endif'
    ].join('\n');
    const variant = await includedTwice(text);
    const copies = variantSyntaxCopies(variant, header, text, {offset: 0, text});
    assert.equal(copies.length, 2);
    const firstBad = text.indexOf(']');
    const different = text.indexOf(')');
    const dead = text.indexOf(']', firstBad + 1);
    assert.equal(inactiveInAllSyntaxCopies(copies, {start: firstBad, end: firstBad + 1}), false);
    assert.equal(inactiveInAllSyntaxCopies(copies, {start: dead, end: dead + 1}), true);
    const issues = variantDelimiterIssues(copies);
    assert.ok(issues.some(issue => issue.start === firstBad && issue.kind === 'mismatched'));
    assert.ok(issues.every(issue => issue.start !== different && issue.start !== dead));
});

test('returns undefined for absent, incomplete, stale, or mismatched snapshots so static diagnostics can run', () => {
    const text = 'float values[2;\r\n';
    const scope = {offset: 0, text};
    const fresh = occurrence(root, text, scope);
    const invalid = [
        undefined, analysis([fresh], false), analysis([occurrence(header, text, scope)]),
        analysis([occurrence(root, text.replace('values', 'stales'), scope)]),
        analysis([fresh, occurrence(root, text, {offset: 0, text: text.slice(1)})])
    ];
    for (const variant of invalid) {
        const copies = variantSyntaxCopies(variant, root, text, scope);
        assert.equal(copies, undefined);
        assert.equal(inactiveInAllSyntaxCopies(copies, {start: 0, end: 1}), false);
        assert.equal(variantDelimiterIssues(copies), undefined);
        assert.deepEqual(variantDelimiterIssues(copies) ?? shaderDelimiterIssues(text, false), shaderDelimiterIssues(text, false));
    }
});

test('refuses a result for overlapping uncertain code and requires non-empty inactive spans', () => {
    const text = 'float values[2;\n';
    const at = text.indexOf('[');
    const span = {start: at, end: at + 1};
    const scope = {offset: 0, text};
    const questionable = occurrence(root, text, scope, [span], [span]);
    const copies = variantSyntaxCopies(analysis([questionable]), root, text, scope);
    assert.equal(copies.length, 1);
    assert.equal(variantDelimiterIssues(copies), undefined);
    assert.equal(inactiveInAllSyntaxCopies(copies, span), false);
    assert.equal(inactiveInAllSyntaxCopies(copies, {start: at, end: at}), false);
    assert.equal(inactiveInAllSyntaxCopies([], span), false);
    assert.equal(variantDelimiterIssues([]), undefined);

    const otherSpan = {start: text.length, end: text.length + 2};
    const withUnrelatedUncertainty = variantSyntaxCopies(analysis([occurrence(root, text, scope, [], [otherSpan])]),
        root, text, scope);
    assert.deepEqual(variantDelimiterIssues(withUnrelatedUncertainty), shaderDelimiterIssues(text, false));
});

test('falls back when macros or an included physical fragment can supply the apparent missing delimiter', async () => {
    const cases = [
        ['#define OPEN (\n#if FLAG\nfloat value = OPEN 3);\n#endif\n'],
        ['#if FLAG\nvoid Render() {\n#include "Shared.hlsl"\n#endif\n', '    return;\n}\n']
    ];
    for (const [text, include] of cases) {
        const files = new Map([[root, text], [header, include]]);
        const result = await analyzeVariant({file: root, segments: [{offset: 0, text}]}, root, 0, new Map([['FLAG', '1']]),
            async file => files.get(file), async (_file, specifier) => specifier === 'Shared.hlsl' ? header : undefined,
            () => false);
        assert.equal(result.complete, true);
        const copies = variantSyntaxCopies(result, root, text, {offset: 0, text});
        assert.ok(shaderDelimiterIssues(copies[0].segment.text, false).length);
        assert.equal(variantDelimiterIssues(copies), undefined);
        if (include) {
            const dependent = variantSyntaxCopies(result, header, include, {offset: 0, text: include});
            assert.ok(shaderDelimiterIssues(dependent[0].segment.text, false).length);
            assert.equal(variantDelimiterIssues(dependent), undefined);
        }
    }
});

test('falls back when a same-file ShaderLab shared program fragment supplies a delimiter', async () => {
    const file = path.resolve('fixture', 'SeparateSegments.shader');
    const source = [
        'Shader "Fixture/Split" {',
        '    HLSLINCLUDE',
        '    #if FLAG',
        '    float Render() {',
        '    #endif',
        '    ENDHLSL',
        '    SubShader { Pass {',
        '        HLSLPROGRAM',
        '        #if FLAG',
        '            return 1;',
        '        }',
        '        #endif',
        '        ENDHLSL',
        '    } }',
        '}'
    ].join('\n');
    const [pass] = shaderPasses(file, source);
    const variant = await analyzeVariant(pass, file, pass.offset, new Map([['FLAG', '1']]),
        async name => name === file ? source : undefined, async () => undefined, () => false);
    assert.equal(variant.complete, true);
    assert.equal(pass.segments.length, 2);
    for (const segment of pass.segments) {
        const copies = variantSyntaxCopies(variant, file, source, segment);
        assert.ok(shaderDelimiterIssues(copies[0].segment.text, false).length);
        assert.equal(variantDelimiterIssues(copies), undefined);
    }
});
