const assert = require('node:assert/strict');
const {test} = require('node:test');
const {liveCommentMacros} = require('../out/liveCommentMacros');

function segment(lines, offset = 0) {
    return {offset, text: lines.join('\r\n')};
}

test('reads stand-alone CRLF flags and values, including quoted semicolons and integer expressions', () => {
    const result = liveCommentMacros([segment([
        '// 🎨 UTF-16 prefix',
        '    //! DEBUG; STEP:1; NONE:0; MASK:0x1f; NEGATIVE:-2; POSITIVE:+3',
        '\t//! ALIAS:STEP; INCLUDE_FILE:"Shared Dir/Foo;Bar.hlsl"',
        '    //! EXPRESSION:(STEP << 1) + MASK'
    ], 17)]);
    assert.deepEqual(result, new Map([
        ['DEBUG', '1'], ['STEP', '1'], ['NONE', '0'], ['MASK', '0x1f'], ['NEGATIVE', '-2'],
        ['POSITIVE', '+3'], ['ALIAS', 'STEP'], ['INCLUDE_FILE', '"Shared Dir/Foo;Bar.hlsl"'],
        ['EXPRESSION', '(STEP << 1) + MASK']
    ]));
});

test('merges shared blocks in source order, then active program overrides and later entries win', () => {
    const first = segment(['//! NAME:1; SHARED_VALUE:1; ONLY_FIRST'], 20);
    const second = segment(['//! NAME:2; SHARED_VALUE:2; ONLY_SECOND'], 120);
    const active = segment(['//! NAME:3; NAME:4; ONLY_ACTIVE', '//! NAME:5'], 200);
    const result = liveCommentMacros([active, first, second]);
    assert.deepEqual(result, new Map([
        ['NAME', '5'], ['SHARED_VALUE', '2'], ['ONLY_FIRST', '1'], ['ONLY_SECOND', '1'], ['ONLY_ACTIVE', '1']
    ]));
    assert.deepEqual(liveCommentMacros([first]), new Map([['NAME', '1'], ['SHARED_VALUE', '1'], ['ONLY_FIRST', '1']]));
    assert.deepEqual(liveCommentMacros([]), new Map());
});

test('rejects inline, continued, documentation, quoted, and malformed directive lookalikes', () => {
    const source = segment([
        '//! @brief explains SHADER_CODE;FAKE_DOC:2',
        '/* Block comment',
        '//! FAKE_BLOCK',
        '*/',
        'float value; //! FAKE_INLINE',
        'string label = "//! FAKE_STRING";',
        '// continued comment \\',
        '//! FAKE_CONTINUATION',
        '#define MACRO \\',
        '//! FAKE_DIRECTIVE_CONTINUATION',
        '//! FAKE_TRAILING \\',
        '    ; FAKE_NEXT',
        '//! FAKE_WHOLE_LINE; BROKEN:; FAKE_REMAINDER',
        '//! FAKE_MALFORMED; BAD-NAME:1',
        '//! FAKE_UNCLOSED: "Missing quote; FAKE_INSIDE',
        '//! FAKE_BAD_EXPR:(1 +)',
        '//! VALID'
    ]);
    assert.deepEqual(liveCommentMacros([source]), new Map([['VALID', '1']]));
});

test('cannot override Unity compiler and internal macros while retaining valid adjacent comments', () => {
    for (const name of ['UNITY_VERSION', 'SHADER_TARGET', 'SHADER_API_METAL', '__LINE__']) {
        const source = segment([`//! ${name}:42`, '//! AVAILABLE']);
        const result = liveCommentMacros([source]);
        assert.ok(!result.has(name), name);
        assert.equal(result.get('AVAILABLE'), '1');
    }
});
