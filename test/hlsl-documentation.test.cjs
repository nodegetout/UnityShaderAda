const assert = require('node:assert/strict');
const {test} = require('node:test');
const {hlslDocumentationAt} = require('../out/hlslDocumentation');

function documentation(source) {
    return hlslDocumentationAt(source, source.lastIndexOf('float Example'));
}

test('reads adjacent line documentation, including CRLF paragraphs and parameter directions', () => {
    const source = [
        '// unrelated comment 🎨',
        '  /// @brief Return the lighting result.',
        '  //! This is also in the first paragraph.',
        '  ///',
        '  /// A separate paragraph.',
        '  /// @param[in,out] color Base color.',
        '  ///   Modified in place.',
        '  //! @param [in] scale Scale factor.',
        '  /// \\returns The computed value.',
        '    float Example(float color, float scale);',
    ].join('\r\n');
    assert.deepEqual(documentation(source), {
        summary: 'Return the lighting result. This is also in the first paragraph.\n\nA separate paragraph.',
        parameters: new Map([['color', 'Base color. Modified in place.'], ['scale', 'Scale factor.']]),
        returns: 'The computed value.',
    });
});

test('reads block comments with optional leading stars or inline commands', () => {
    const source = [
        '/**',
        ' * \\brief Use the texture sample.',
        ' *',
        ' * Uses the given color if missing.',
        ' * \\param color The fallback.',
        ' * @return The result.',
        ' */',
        'float Example(float color);',
    ].join('\n');
    assert.deepEqual(documentation(source), {
        summary: 'Use the texture sample.\n\nUses the given color if missing.',
        parameters: new Map([['color', 'The fallback.']]), returns: 'The result.',
    });
    const inline = '/*! Inline summary @param color Color. \\return Output. */ float Example(float color);';
    assert.deepEqual(documentation(inline), {
        summary: 'Inline summary', parameters: new Map([['color', 'Color.']]), returns: 'Output.',
    });
});

test('does not borrow separated, trailing or hidden comments from other constructs', () => {
    for (const prefix of [
        '/// separated\r\n  \r\n',
        '/** separated */\n\n',
        '/// previous declaration\nfloat previous();\n',
        '/// intercepted\n// ordinary\n',
        '/// intercepted\n/* ordinary */\n',
        '/// followed by directive\n#define VALUE 1\n',
        'float previous; /// trailing\n',
        'float previous; /** trailing\n * comment */\n',
        '///< explicit trailing\n',
        '/*!< explicit trailing */\n',
        'const string literal = "/// hidden";\n',
        '/* ordinary leading comment\n /// hidden\n*/\n',
        '#define DECL(name) \\\r\n   /// Hidden\r\n',
        '// continued comment \\\n   /// Hidden\n',
        '/// ' + 'x'.repeat(17000) + '\n/// still part of the oversized group\n',
    ]) {
        assert.equal(documentation(prefix + 'float Example();'), undefined, prefix.slice(0, 80));
    }
    assert.equal(documentation('// previous ordinary comment\n/// legitimate lead\nfloat Example();').summary,
        'legitimate lead');
});

test('permits documentation consisting only of named fields and ignores incomplete declarations', () => {
    const source = '/// @param value Input.\nfloat Example(float value);';
    assert.deepEqual(documentation(source), {summary: '', parameters: new Map([['value', 'Input.']])});
    assert.equal(hlslDocumentationAt(source, -1), undefined);
    assert.equal(hlslDocumentationAt(source, source.length), undefined);
    assert.equal(documentation('/** @brief unfinished\nfloat Example();'), undefined);
});
