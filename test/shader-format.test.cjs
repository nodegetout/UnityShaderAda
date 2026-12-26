const {test} = require('node:test');
const assert = require('node:assert/strict');
const {formatShader} = require('../out/shaderFormat');

test('indents ShaderLab and HLSL without rewriting comments, tokens or out-of-range lines', () => {
    const input = [
        '  Shader "Fixture/{Name}" {',
        'SubShader {',
        ' Pass {',
        'CGPROGRAM',
        '#   define WRAP(x) { \\',
        '\t x; }',
        '#if FIRST',
        'float4 frag() {',
        'return 1;',
        '}',
        '#else',
        'float4 frag() {',
        '/* keep these braces {',
        '  original comment indentation */',
        'return 0; // }',
        '}',
        '#endif',
        'ENDCG',
        '}',
        '}',
        '}',
        '',
    ].join('\r\n');
    const expected = [
        'Shader "Fixture/{Name}" {',
        '  SubShader {',
        '    Pass {',
        '      CGPROGRAM',
        '        #   define WRAP(x) { \\',
        '\t x; }',
        '        #if FIRST',
        '          float4 frag() {',
        '            return 1;',
        '          }',
        '        #else',
        '          float4 frag() {',
        '            /* keep these braces {',
        '  original comment indentation */',
        '            return 0; // }',
        '          }',
        '        #endif',
        '      ENDCG',
        '    }',
        '  }',
        '}',
        '',
    ].join('\r\n');
    const options = {shaderlab: true, tabSize: 2, insertSpaces: true};
    assert.equal(formatShader(input, options), expected);
    assert.equal(formatShader(expected, options), expected);
    assert.equal(formatShader(input, {...options, startLine: 8, endLine: 10}),
        input.replace('return 1;\r\n}\r\n#else', '            return 1;\r\n          }\r\n        #else'));

    const standalone = 'void compute() {\n// keep continuation \\\n  /* continued comment\nif (ready) {\noutput = 1;\n}\n}\n';
    assert.equal(formatShader(standalone, {...options, shaderlab: false, insertSpaces: false}),
        'void compute() {\n\t// keep continuation \\\n  /* continued comment\n\tif (ready) {\n\t\toutput = 1;\n\t}\n}\n');
});

test('optionally indents complete ShaderLab HLSL and CG constant buffers', () => {
    const source = [
        'Shader "Fixture" {',
        'SubShader {',
        'Pass {',
        'CBUFFER_START(NotInProgram)',
        'float ShaderLabLookalike;',
        'CBUFFER_END',
        'HLSLPROGRAM',
        'CBUFFER_START ( UnityPerMaterial ) // opener comment',
        'float4 Color;',
        '#if USE_FOG',
        'float Fog;',
        '#endif',
        '/* keep body',
        '  comment layout */',
        'CBUFFER_END // closing comment',
        'float Outside;',
        'ENDHLSL',
        'CGPROGRAM',
        'CBUFFER_START(CgValues)',
        'float CgValue;',
        'CBUFFER_END',
        'ENDCG',
        '}',
        '}',
        '}',
    ].join('\r\n');
    const options = {shaderlab: true, tabSize: 2, insertSpaces: true};
    const base = formatShader(source, options);
    assert.equal(formatShader(source, {...options, indentCbuffer: false}), base);
    const enabled = {...options, indentCbuffer: true};
    const expected = base.replace(/^.*(?:float4 Color;|float Fog;|\/\* keep body|float CgValue;)$/gm,
        line => '  ' + line);
    assert.equal(formatShader(source, enabled), expected);
    assert.equal(formatShader(expected, enabled), expected);
    assert.equal(formatShader(source, {...enabled, startLine: 10, endLine: 10}),
        source.replace('float Fog;', '            float Fog;'));
});

test('indents standalone HLSL buffers and rejects lookalikes and unmatched boundaries', () => {
    const source = [
        '#define LOOKALIKE CBUFFER_START(FromDirective)',
        '// CBUFFER_START(FromComment)',
        '12CBUFFER_START(NumericPrefix)',
        'float First;',
        'CBUFFER_END',
        'CBUFFER_START(23)',
        'float Second;',
        'CBUFFER_END',
        '"string prefix" CBUFFER_START(StringPrefix)',
        'float Third;',
        'CBUFFER_END',
        'CBUFFER_START \u0028 Valid \u0029',
        'float ValidValue;',
        'CBUFFER_END',
        '#if FIRST',
        'CBUFFER_START(CrossBranch)',
        'float Branch;',
        '#else',
        'CBUFFER_END',
        '#endif',
        'CBUFFER_START(Unterminated)',
        'float Tail;',
    ].join('\n');
    const options = {shaderlab: false, tabSize: 2, insertSpaces: false};
    assert.equal(formatShader(source, {...options, indentCbuffer: true}),
        formatShader(source, options).replace('float ValidValue;', '\tfloat ValidValue;'));
});

test('does not pair delimiters across distinct ShaderLab programs or curly scopes', () => {
    const source = [
        'Shader "Fixture" { SubShader { Pass {',
        'HLSLPROGRAM',
        'CBUFFER_START(OldProgram)',
        'float Old;',
        'ENDHLSL',
        'CGPROGRAM',
        'float New;',
        'CBUFFER_END',
        'void fn() {',
        'CBUFFER_START(Inner)',
        'float Inner;',
        '}',
        'float Outer;',
        'CBUFFER_END',
        'ENDCG',
        '} } }',
    ].join('\n');
    const options = {shaderlab: true, tabSize: 2, insertSpaces: true};
    assert.equal(formatShader(source, {...options, indentCbuffer: true}), formatShader(source, options));
});

test('supports hierarchy, follow-code, flush-left and verbatim directive indentation', () => {
    const source = [
        'void main() {',
        '    #if OUTER',
        'float z;',
        '\t#if INNER',
        'float inner;',
        '#elif OTHER',
        'float other;',
        '#else',
        'float fallback;',
        '\t  #endif',
        ' #endif',
        '}',
        '',
    ].join('\n');
    const options = {shaderlab: false, tabSize: 2, insertSpaces: true};
    const lines = source.split('\n');
    const expected = (depths) => lines.map((line, index) =>
        depths[index] === null ? line : ' '.repeat(depths[index] * 2) + line.trimStart()).join('\n');
    const hierarchy = expected([0, 1, 2, 2, 3, 2, 3, 2, 3, 2, 1, 0, 0]);
    assert.equal(formatShader(source, options), hierarchy);
    assert.equal(formatShader(source, {...options, preprocessorStyle: 'hierarchy'}), hierarchy);
    assert.equal(formatShader(source, {...options, preprocessorStyle: 'followCode'}),
        expected([0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0]));
    assert.equal(formatShader(source, {...options, preprocessorStyle: 'flushLeft'}),
        expected([0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0]));
    assert.equal(formatShader(source, {...options, preprocessorStyle: 'preservePreprocessor'}),
        expected([0, null, 1, null, 1, null, 1, null, 1, null, null, 0, 0]));
});

test('keeps CBUFFER, continuation and range protections across preprocessor styles', () => {
    const source = [
        '  Shader "Fixture" {',
        'SubShader {',
        'HLSLINCLUDE',
        'CBUFFER_START(Params)',
        '  #define WRAP(x) x \\',
        '\t   + 1 // unchanged continuation',
        '  #if FEATURE',
        'float Scalar;',
        '   #endif',
        'CBUFFER_END',
        'ENDHLSL',
        '}',
        '}',
    ];
    const options = {shaderlab: true, tabSize: 2, insertSpaces: true, indentCbuffer: true,
        startLine: 4, endLine: 8};
    const expected = {
        hierarchy: ['      #define WRAP(x) x \\', '      #if FEATURE', '          float Scalar;', '      #endif'],
        followCode: ['      #define WRAP(x) x \\', '      #if FEATURE', '        float Scalar;', '      #endif'],
        flushLeft: ['#define WRAP(x) x \\', '#if FEATURE', '        float Scalar;', '#endif'],
        preservePreprocessor: ['  #define WRAP(x) x \\', '  #if FEATURE', '        float Scalar;', '   #endif'],
    };
    for (const [preprocessorStyle, values] of Object.entries(expected)) {
        const result = [...source];
        [result[4], result[6], result[7], result[8]] = values;
        assert.equal(formatShader(source.join('\r\n'), {...options, preprocessorStyle}), result.join('\r\n'));
    }
});

test('retains branch scope convergence even if directive indentation is disabled', () => {
    const source = 'void f() {\n#if A\nif (a) {\n#else\nif (b) {\n#endif\ncall();\n}\n}\n';
    const options = {shaderlab: false, tabSize: 2, insertSpaces: true};
    for (const preprocessorStyle of ['hierarchy', 'followCode', 'flushLeft', 'preservePreprocessor']) {
        const result = formatShader(source, {...options, preprocessorStyle});
        assert.match(result, /#endif\n {4}call\(\);\n {2}\}\n\}/);
    }
});
