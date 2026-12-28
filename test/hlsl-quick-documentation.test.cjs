const assert = require('node:assert/strict');
const {test} = require('node:test');
const {hlslQuickDeclaration} = require('../out/hlslQuickDocumentation');
const {macroDefinition, macroExpansionPreview} = require('../out/preprocessorMacros');
const {unknownMacro} = require('../out/preprocessor');

test('macro documentation expands a single object-like or function-like invocation', () => {
    const macros = new Map([
        ['ADA_JOIN', macroDefinition('(a, b) a ## b')],
        ['ADA_WIDE', '1'],
        ['ADA_USE_WIDE', 'ADA_JOIN(ADA_, WIDE)'],
        ['VALUE', unknownMacro],
        ['MAYBE', 'VALUE + 0.25'],
        ['EMPTY', ''],
    ]);
    assert.equal(macroExpansionPreview('ADA_USE_WIDE', ' && other', macros), '1');
    assert.equal(macroExpansionPreview('ADA_JOIN', '(ADA_, WIDE) + untouched', macros), '1');
    assert.equal(macroExpansionPreview('ADA_JOIN', '(ADA_, WIDE', macros), undefined);
    assert.equal(macroExpansionPreview('MAYBE', '', macros), undefined);
    assert.equal(macroExpansionPreview('EMPTY', '', macros), '');
    assert.equal(macroExpansionPreview('MISSING', '', macros), undefined);
    macros.set('ADA_WIDE', '0');
    assert.equal(macroExpansionPreview('ADA_USE_WIDE', '', macros), '0');
});

test('quick documentation presents the selected declaration, namespace and return semantic', () => {
    const source = [
        '// file heading 🎨',
        'namespace Outer { namespace Inner {',
        'typedef float2',
        '    Shape;',
        '/// Reads a pair.',
        'Shape Read(',
        '    float gain',
        ') : SV_Target { return gain.xx; }',
        '}}',
    ].join('\r\n');
    const segment = {text: source, offset: 0};
    const alias = hlslQuickDeclaration(segment, source, 'Shape', source.indexOf('Shape;'));
    assert.equal(alias.syntax, 'typedef float2\r\n    Shape;');
    assert.equal(alias.namespace, 'Outer::Inner');
    const fn = hlslQuickDeclaration(segment, source, 'Read', source.indexOf('Read('));
    assert.equal(fn.syntax, 'Shape Read(float gain) : SV_Target');
    assert.equal(fn.namespace, 'Outer::Inner');
    assert.equal(fn.signature.documentation.summary, 'Reads a pair.');
    assert.equal(hlslQuickDeclaration(segment, source, 'gain', source.indexOf('gain')), undefined);
});

test('macro documentation preserves a pasted HLSL floating token', () => {
    const macros = new Map([['PASTE', macroDefinition('(a, b) a ## b')]]);
    assert.equal(macroExpansionPreview('PASTE', '(1., 5f)', macros), '1.5f');
    assert.equal(macroExpansionPreview('PASTE', '(.5, e-2)', macros), undefined);
});
