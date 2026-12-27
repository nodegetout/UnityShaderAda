const assert = require('node:assert/strict');
const {test} = require('node:test');
const {hlslDocumentationAt} = require('../out/hlslDocumentation');
const {generateHlslDocComment} = require('../out/hlslDocGeneration');

function trigger(source, marker, shaderlab = false) {
    const offset = source.indexOf(marker);
    assert.notEqual(offset, -1, marker);
    return generateHlslDocComment(source, offset + marker.length, shaderlab);
}

test('parses adjacent XML docs and decodes entities without affecting existing Doxygen', () => {
    const source = [
        '// 🎨',
        '  ///<summary>Brightness &lt; 1 and R &amp; G.',
        '  /// Accepts &quot;named&quot; and &apos;single-quoted&apos; inputs.</summary>',
        '  /// <param name="amount">Scale &gt; 0.</param>',
        '  /// <param name="color">RGB &amp; alpha.</param>',
        '  /// <returns>Tone &lt; output.</returns>',
        '  float Shade(float amount, float3 color);'
    ].join('\r\n');
    assert.deepEqual(hlslDocumentationAt(source, source.indexOf('float Shade')), {
        summary: 'Brightness < 1 and R & G. Accepts "named" and \'single-quoted\' inputs.',
        parameters: new Map([['amount', 'Scale > 0.'], ['color', 'RGB & alpha.']]),
        returns: 'Tone < output.'
    });
    const doxygen = '/// @param amount Existing syntax.\nvoid Shade(float amount);';
    assert.deepEqual(hlslDocumentationAt(doxygen, doxygen.indexOf('void Shade')), {
        summary: '', parameters: new Map([['amount', 'Existing syntax.']])
    });
});

test('withholds generation inside strings, block comments, directive continuation, and incomplete declarations', () => {
    const cases = [
        ['const string text = "///";\nfloat Shade() { return 0; }', '///'],
        ['/*\n///\n*/\nfloat Shade() { return 0; }', '///'],
        ['#define BODY \\\n///\nfloat Shade() { return 0; }', '///'],
        ['///\nfloat Shade(', '///'],
        ['///\nfloat Shade(float amount', '///'],
        ['///\n\nfloat Shade() { return 0; }', '///'],
        ['float previous; ///\nfloat Shade() { return 0; }', '///']
    ];
    for (const [source, marker] of cases) assert.equal(trigger(source, marker), undefined, source);
    assert.equal(trigger('Shader "Example" {\n    ///\n    Properties {}\n}', '///', true), undefined);
});

function expectEdit(source, marker, expected, cursorNeedle, shaderlab = false) {
    const result = trigger(source, marker, shaderlab);
    assert.ok(result, marker);
    const start = source.indexOf(marker);
    const cursorLine = expected.indexOf(cursorNeedle);
    assert.ok(cursorLine >= 0);
    assert.deepEqual(result, {
        start, end: start + marker.length, text: expected,
        cursor: start + cursorLine + cursorNeedle.length
    });
    return source.slice(0, result.start) + result.text + source.slice(result.end);
}

test('generates an XML function template preserving CRLF, indent, and cursor location', () => {
    const source = ['// 🎨', '\t  ///', '\t  float Shade(in float color, out float amount) { return color; }'].join('\r\n');
    const expected = [
        '/// <summary>',
        '\t  /// ',
        '\t  /// </summary>',
        '\t  /// <param name="color"></param>',
        '\t  /// <param name="amount"></param>',
        '\t  /// <returns></returns>'
    ].join('\r\n');
    const patched = expectEdit(source, '///', expected, '\r\n\t  /// ');
    assert.equal(patched, source.replace('///', expected));
});

test('generates a Doxygen void function template without a return tag', () => {
    const source = '    //*\n    void Write(inout float value) { value = 0; }';
    expectEdit(source, '//*', ['/**', '     * @brief ', '     * @param value ', '     */'].join('\n'), ' * @brief ');
});

test('generates summary-only documentation for globals and struct fields in their HLSL scope', () => {
    const global = '///\nstatic const float GlobalScale = 1;';
    expectEdit(global, '///', ['/// <summary>', '/// ', '/// </summary>'].join('\n'), '\n/// ');
    const shader = [
        'Shader "Example" {',
        '    HLSLINCLUDE',
        '    struct Payload {',
        '        //*',
        '        float3 color : COLOR;',
        '    };',
        '    ENDHLSL',
        '}'
    ].join('\n');
    expectEdit(shader, '//*', ['/**', '         * @brief ', '         */'].join('\n'), ' * @brief ', true);
});

test('offers summary documentation for a ShaderLab property and parameter documentation for a macro', () => {
    const shader = [
        'Shader "Fixture/Property" {',
        '    Properties {',
        '        ///',
        '        _Tint ("Tint", Color) = (1, 1, 1, 1)',
        '    }',
        '}'
    ].join('\n');
    expectEdit(shader, '///', ['/// <summary>', '        /// ', '        /// </summary>'].join('\n'), '\n        /// ', true);
    const macro = '//*\n#define AMPLIFY(value) ((value) * 2)';
    expectEdit(macro, '//*', ['/**', ' * @brief ', ' * @param value ', ' */'].join('\n'), ' * @brief ');
});
