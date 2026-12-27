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

test('optionally moves attached opening braces without touching lexical content', () => {
    const input = [
        'Shader "Fixture/{Name}" {',
        'SubShader {',
        'Pass { /* pass opener */',
        'HLSLPROGRAM',
        '#define WRAP(x) { \\',
        '\t if (x) { \\',
        '  } }',
        'void Draw() { // comment ends with {',
        '/* literal {',
        '  comment body { */',
        'const string Text = "{ //";',
        'if (enabled) {',
        'Draw();',
        '}',
        'if (ready /* { */) { /* nested {',
        '  comment continuation */',
        '}',
        'if (inlineBody) { Draw(); }',
        '}',
        'ENDHLSL',
        '}',
        '}',
        '}',
        '',
    ].join('\r\n');
    const options = {shaderlab: true, tabSize: 2, insertSpaces: true};
    const preserve = formatShader(input, options);
    assert.equal(formatShader(input, {...options, braceStyle: 'preserve'}), preserve);
    const allman = {...options, braceStyle: 'allman'};
    const formatted = formatShader(input, allman);
    assert.match(formatted, /^Shader "Fixture\/\{Name\}"\r\n\{\r\n  SubShader\r\n  \{\r\n    Pass\r\n    \{ \/\* pass opener \*\//);
    assert.ok(formatted.includes('#define WRAP(x) { \\\r\n\t if (x) { \\\r\n  } }'));
    assert.ok(formatted.includes('void Draw()\r\n        { // comment ends with {'));
    assert.ok(formatted.includes('if (enabled)\r\n          {'));
    assert.ok(formatted.includes('if (ready /* { */)\r\n          { /* nested {\r\n  comment continuation */'));
    assert.ok(formatted.includes('const string Text = "{ //";'));
    assert.ok(formatted.includes('if (inlineBody) { Draw(); }'));
    assert.equal(formatted.replace(/\r\n/g, '').includes('\n'), false);
    assert.equal(formatShader(formatted, allman), formatted);
});

test('limits Allman changes to original selected lines and preserves the final newline state', () => {
    const input = ['void F() {', 'if (selected) {', '\tSelected();', '\t}', '  if (unselected) {', '  }', '}'].join('\r\n');
    const options = {shaderlab: false, tabSize: 2, insertSpaces: true, braceStyle: 'allman'};
    const expected = [
        'void F() {',
        '  if (selected)',
        '  {',
        '    Selected();',
        '  }',
        '  if (unselected) {',
        '  }',
        '}',
    ].join('\r\n');
    assert.equal(formatShader(input, {...options, startLine: 1, endLine: 3}), expected);
    assert.equal(formatShader('void F() {', options), 'void F()\n{');
    assert.equal(formatShader('void F()\rif (x) {', options), 'void F()\rif (x)\r{');
});

test('attaches recognizable block braces when both lines are selected and preserves comments', () => {
    const input = [
        'Shader "Example"', '{', 'SubShader', '{', 'Pass', '{', 'HLSLPROGRAM',
        'namespace Outer', '{ /* opener */', 'void F()', '{',
        'if (ready) // preserve the comment line', '{', 'Work();', '}', 'else', '{', 'Other();', '}',
        '}', '}', 'ENDHLSL', '}', '}', '}', '',
    ].join('\r\n');
    const options = {shaderlab: true, tabSize: 2, insertSpaces: true, braceStyle: 'attach'};
    const formatted = formatShader(input, options);
    assert.match(formatted, /^Shader "Example" \{\r\n  SubShader \{\r\n    Pass \{/);
    assert.match(formatted, /namespace Outer \{ \/\* opener \*\/\r\n {10}void F\(\) \{/);
    assert.match(formatted, /if \(ready\) \/\/ preserve the comment line\r\n {12}\{\r\n {14}Work\(\);/);
    assert.match(formatted, /else \{\r\n {14}Other\(\);/);
    assert.equal(formatShader(formatted, options), formatted);
    assert.equal(formatShader(formatShader(formatted, {...options, braceStyle: 'allman'}), options), formatted);
    assert.equal(formatShader('void F()\n{\n}\n', {...options, shaderlab: false, startLine: 1, endLine: 1}),
        'void F()\n{\n}\n');
});

test('spaces HLSL assignments and trims eligible rows without changing lexical content', () => {
    const source = [
        '#define OBJ a=b \\',
        ' x+=y   ',
        'void F() {  ',
        'int x=2;  ',
        'x<<=1;',
        'x = (x!=2);',
        'x=Cond(x<=1, x>=0);',
        'TEXT(x=y);',
        'PACK(',
        'left=right);',
        'array[x=2]=4;',
        'x/* =   */ =2; // keep ==   ',
        'const string T="== a+=b //";',
        '/* keep trailing whitespace   ',
        ' and its original indentation */  ',
        '   ',
        '}',
    ].join('\n');
    const options = {shaderlab: false, tabSize: 2, insertSpaces: true, spaceAroundAssignment: true,
        trimTrailingWhitespace: true, insertFinalNewline: true};
    const expected = [
        '#define OBJ a=b \\', ' x+=y   ', 'void F() {', '  int x = 2;', '  x <<= 1;', '  x = (x!=2);',
        '  x = Cond(x<=1, x>=0);', '  TEXT(x=y);', '  PACK(', '  left=right);', '  array[x=2] = 4;',
        '  x/* =   */ =2; // keep ==   ', '  const string T = "== a+=b //";',
        '  /* keep trailing whitespace   ', ' and its original indentation */  ', '', '}', '',
    ].join('\n');
    assert.equal(formatShader(source, options), expected);
    assert.equal(formatShader(expected, options), expected);
    assert.equal(formatShader(source, {...options, startLine: 3, endLine: 4}),
        source.replace('int x=2;  \nx<<=1;', '  int x = 2;\n  x <<= 1;'));
    assert.equal(formatShader('float x;\r\n\r\n', {...options, insertFinalNewline: false}), 'float x;');
    assert.equal(formatShader('#define LINE x \\\n', {...options, insertFinalNewline: false}), '#define LINE x \\\n');
    assert.equal(formatShader('float x; \\  ', options), 'float x; \\  ');
    assert.equal(formatShader('#define LINE x \\  \nx=y;   \n', options), '#define LINE x \\  \nx=y;   \n');
});
