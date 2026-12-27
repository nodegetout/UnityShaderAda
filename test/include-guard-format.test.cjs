const assert = require('node:assert/strict');
const {test} = require('node:test');
const {formatShader} = require('../out/shaderFormat');

const options = {tabSize: 2, insertSpaces: true, shaderlab: false, includeFile: true};
const exempt = {...options, indentIncludeGuard: false};

test('only exempts the conventional whole-include guard while keeping other indentation levels', () => {
    const lines = [
        '// license',
        '',
        '#ifndef EXAMPLE_INCLUDED // opening guard',
        '/* still before the matching define */',
        '#define EXAMPLE_INCLUDED 1',
        '#if FEATURE',
        'CBUFFER_START(Params)',
        'float4 color;',
        'CBUFFER_END',
        '#else',
        'float Shade() {',
        'return 0;',
        '}',
        '#endif',
        '#endif /* EXAMPLE_INCLUDED */',
        '// trailer',
        ''
    ];
    const eol = '\r\n';
    const source = lines.join(eol);
    const legacy = formatShader(source, {...options, indentCbuffer: true});
    assert.equal(legacy, formatShader(source, {...options, indentIncludeGuard: true, indentCbuffer: true}));
    assert.match(legacy, /\r\n  #define EXAMPLE_INCLUDED 1\r\n  #if FEATURE\r\n/);
    assert.equal(formatShader(source, {...exempt, indentCbuffer: true}), [
        '// license',
        '',
        '#ifndef EXAMPLE_INCLUDED // opening guard',
        '/* still before the matching define */',
        '#define EXAMPLE_INCLUDED 1',
        '#if FEATURE',
        '  CBUFFER_START(Params)',
        '    float4 color;',
        '  CBUFFER_END',
        '#else',
        '  float Shade() {',
        '    return 0;',
        '  }',
        '#endif',
        '#endif /* EXAMPLE_INCLUDED */',
        '// trailer',
        ''
    ].join(eol));
});

test('recognizes the guard outside the selected range and edits only selected physical lines', () => {
    const source = [
        ' #ifndef EXAMPLE_INCLUDED',
        '   #define EXAMPLE_INCLUDED',
        '  #if FEATURE',
        '      float result;',
        '  #endif',
        '  #endif'
    ].join('\n');
    assert.equal(formatShader(source, {...exempt, startLine: 3, endLine: 3}), source.replace('      float', '  float'));
    assert.equal(formatShader(source, {...options, startLine: 3, endLine: 3}), source.replace('      float', '    float'));
});

test('keeps existing behavior for non-include files, ShaderLab, and other styles', () => {
    const include = ' #ifndef EXAMPLE_INCLUDED\n #define EXAMPLE_INCLUDED\n float value;\n #endif\n';
    for (const mode of ['followCode', 'flushLeft', 'preservePreprocessor']) {
        const styled = {...options, preprocessorStyle: mode};
        assert.equal(formatShader(include, {...styled, indentIncludeGuard: false}), formatShader(include, styled), mode);
    }
    for (const fileOptions of [{includeFile: false}, {includeFile: undefined}, {shaderlab: true}]) {
        const selected = {...options, ...fileOptions};
        assert.equal(formatShader(include, {...selected, indentIncludeGuard: false}), formatShader(include, selected));
    }
});

test('keeps hierarchy for partial, branched, or malformed lookalikes', () => {
    const variants = [
        ['preceding directive', '#pragma once\n#ifndef G\n#define G\nfloat y;\n#endif'],
        ['trailing code', '#ifndef G\n#define G\nfloat y;\n#endif\nfloat after;'],
        ['outer else', '#ifndef G\n#define G\nfloat y;\n#else\nfloat z;\n#endif'],
        ['outer elif', '#ifndef G\n#define G\nfloat y;\n#elif OTHER\nfloat z;\n#endif'],
        ['nested guard undefinition', '#ifndef G\n#define G\n#if FEATURE\n#undef G\n#endif\nfloat y;\n#endif'],
        ['different define target', '#ifndef G\n#define H\nfloat y;\n#endif'],
        ['late define', '#ifndef G\nfloat y;\n#define G\n#endif'],
        ['malformed opener', '#ifndef G EXTRA\n#define G\nfloat y;\n#endif'],
        ['function-like define', '#ifndef G\n#define G(x) x\nfloat y;\n#endif'],
        ['unmatched nested directive', '#ifndef G\n#define G\n#if FEATURE\nfloat y;\n#endif'],
        ['unterminated outer directive', '#ifndef G\n#define G\nfloat y;'],
        ['multiline macro before guard', '#define HEADER \\\n  fake\n#ifndef G\n#define G\nfloat y;\n#endif'],
        ['matching define follows a different continued directive', '#ifndef G\n#define OTHER \\\nG\n#define G\nfloat y;\n#endif']
    ];
    for (const [reason, source] of variants) {
        assert.equal(formatShader(source, exempt), formatShader(source, options), reason);
    }
});
