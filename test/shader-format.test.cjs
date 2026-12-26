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
