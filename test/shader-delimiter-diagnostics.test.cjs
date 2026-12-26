const assert = require('node:assert/strict');
const {test} = require('node:test');
const {shaderDelimiterIssues} = require('../out/shaderDelimiterDiagnostics');

test('reports exact UTF-16 spans for unmatched and mismatched delimiters after CRLF and splices', () => {
    const source = [
        '// 🎨 [ignored}}',
        '#define BAD "xx" \\',
        ' { [ (( ] }',
        'float4 x = float4(\\',
        '  a, b];',
    ].join('\r\n');
    const problems = shaderDelimiterIssues(source, false);
    assert.deepEqual(problems, [
        {start: source.lastIndexOf('('), end: source.lastIndexOf('(') + 1, kind: 'unclosed',
            message: "Unclosed '('. Expected ')'."},
        {start: source.lastIndexOf(']'), end: source.lastIndexOf(']') + 1, kind: 'mismatched',
            message: "Expected ')' before ']'."},
    ]);
    assert.deepEqual(shaderDelimiterIssues(')}', false).map(issue => [issue.start, issue.kind]),
        [[0, 'unexpected'], [1, 'unexpected']]);
});

test('ignores continued comments, escaped strings, character literals and line-spliced directives', () => {
    const source = [
        '/\\',
        '/ continued line comment [ \\',
        '    ] } or )',
        '/* comment ( { ] */',
        String.raw`const text = "escaped \" mismatch {[}";`,
        "int ch = '}';",
        '#de\\',
        'fine BODY } { (( \\',
        '  (( [',
        '#include "file{.hlsl"',
        'float normal() { return (v[0]); }',
    ].join('\n');
    assert.deepEqual(shaderDelimiterIssues(source, false), []);
});

test('isolates ShaderLab braces from each Cg and HLSL program', () => {
    const source = [
        'Shader "Sample/🎨{name}" {',
        ' SubShader { Pass { CGPROGRAM',
        '  int value = args[0;',
        ' ENDCG }',
        ' Pass {',
        ' HLSLPROGRAM',
        '  float x = value);',
        ' ENDHLSL }',
        ' }',
        '}',
    ].join('\n');
    const issues = shaderDelimiterIssues(source, true);
    assert.deepEqual(issues.map(({start, end, kind}) => [source.slice(start, end), kind]),
        [['[', 'unclosed'], [')', 'unexpected']]);
    assert.deepEqual(shaderDelimiterIssues('Shader "x" { HLSLPROGRAM\n float f() {\n}', true), []);
});

test('suppresses the region with ambiguous branches and keeps independent regions', () => {
    const source = [
        'Shader "Demo" { SubShader {',
        ' Pass { HLSLPROGRAM',
        ' #i\\',
        'f PLATFORM',
        ' if (flag) {',
        ' #else',
        ' while (other) {',
        ' #endif',
        ' }',
        ' ENDHLSL }',
        ' Pass { CGPROGRAM',
        ' #if AA',
        ' float y = a[0];',
        ' #else',
        ' float y = function();',
        ' #endif',
        ' float z = fun(1];',
        ' ENDCG }',
        ' }',
    ].join('\n');
    const issues = shaderDelimiterIssues(source, true);
    assert.deepEqual(issues.map(({start, kind}) => [start, kind]),
        [[source.indexOf('{'), 'unclosed'], [source.lastIndexOf('('), 'unclosed'], [source.lastIndexOf(']'), 'mismatched']]);
});
