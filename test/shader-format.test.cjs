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
