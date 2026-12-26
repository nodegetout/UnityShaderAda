const assert = require('node:assert/strict');
const {test} = require('node:test');
const {shaderTagsFormattingEdits} = require('../out/shaderTagsFormatting');

function apply(source, edits) {
    for (const {start, end, text} of [...edits].reverse()) {
        source = source.slice(0, start) + text + source.slice(end);
    }
    return source;
}

test('collapses SubShader and Pass Tags with bounded UTF-16 edits and preserves CRLF outside', () => {
    const source = [
        'Shader "🎨/Tag Test" {',
        '    SubShader {',
        '        Tags',
        '        {',
        String.raw`            "Queue"="AlphaTest+4" "Note" = "a { \" // # 🎨"`,
        '        } // preserve suffix',
        '        Pass { Tags {',
        '            "LightMode" = "ForwardBase"',
        '        } }',
        '    }',
        '}',
        '',
    ].join('\r\n');
    const edits = shaderTagsFormattingEdits(source);
    assert.equal(edits.length, 2);
    assert.equal(edits[0].start, source.indexOf('Tags'));
    assert.ok(edits[0].end < edits[1].start);
    assert.equal(apply(source, edits), [
        'Shader "🎨/Tag Test" {',
        '    SubShader {',
        String.raw`        Tags { "Queue" = "AlphaTest+4" "Note" = "a { \" // # 🎨" } // preserve suffix`,
        '        Pass { Tags { "LightMode" = "ForwardBase" } }',
        '    }',
        '}',
        '',
    ].join('\r\n'));
    assert.deepEqual(shaderTagsFormattingEdits(apply(source, edits)), []);
});

test('recognizes legacy GrabPass Tags and skips unrelated nested blocks', () => {
    const source = 'Shader "Fixture" { SubShader { GrabPass /* comment */ { "_Grab"\n' +
        ' Tags {\n "LightMode" = "Always"\n } } Other { Tags {\n "A"="B"\n } } } }';
    const edits = shaderTagsFormattingEdits(source);
    assert.equal(edits.length, 1);
    assert.equal(edits[0].text, 'Tags { "LightMode" = "Always" }');
});

test('uses inclusive physical selection bounds and requires the full block', () => {
    const source = 'Shader "Fixture" {\n SubShader {\n Tags\n { "Queue"="Geometry"\n }\n }\n}\n';
    assert.equal(shaderTagsFormattingEdits(source, {startLine: 2, endLine: 4}).length, 1);
    for (const selection of [
        {startLine: 3, endLine: 4}, {startLine: 2, endLine: 3}, {startLine: 0, endLine: 1},
        {startLine: 4, endLine: 2}, {startLine: -1, endLine: 4},
    ]) {
        assert.deepEqual(shaderTagsFormattingEdits(source, selection), []);
    }
});

test('skips comments, directives, HLSL and non-command Tags tokens', () => {
    const source = [
        'Shader "Fixture" {',
        ' Properties { Tags ("Tags", Float) = 0',
        ' [Tags] _Detail ("Detail", Float) = 0',
        ' Tags { "Not"="Valid"',
        ' } }',
        ' SubShader {',
        '   /* Tags { "A"="B"',
        '      } */',
        '   // comment continued \\',
        '   Tags { "A"="B" }',
        '   #define INSERT Tags { \\',
        '     "A"="B" }',
        '   Tags {',
        '     #if ENABLE_TAG',
        '     "A"="B"',
        '     #endif',
        '   }',
        '   Tags /* preserve this */ {',
        '     "A"="B"',
        '   }',
        '   Pass {',
        '     HLSLPROGRAM',
        '     Tags { "A"="B"',
        '     }',
        '     ENDHLSL',
        '   }',
        ' }',
        '}',
    ].join('\n');
    assert.deepEqual(shaderTagsFormattingEdits(source), []);
});

test('skips malformed or extra tag contents and ignores already-inline blocks', () => {
    const blocks = [
        'Tags {\n "Queue" = opaque\n }',
        'Tags {\n "Queue" = "Geometry", "A" = "B"\n }',
        'Tags {\n "Queue" = "Geometry" Extra\n }',
        'Tags {\n "Queue" = "Geometry" // preserve me\n }',
        'Tags {\n "Queue" = "Geometry" "B"\n }',
        'Tags {\n "Queue" = "Geometry"\n',
        'Tags { "Queue"="Geometry" }',
    ];
    for (const block of blocks) {
        assert.deepEqual(shaderTagsFormattingEdits(`Shader "s" { SubShader { ${block}\n } }`), [], block);
    }
});
