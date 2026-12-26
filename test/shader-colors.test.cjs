const {test} = require('node:test');
const assert = require('node:assert/strict');
const {shaderColors} = require('../out/shaderColors');

test('returns exact editable ShaderLab Color and channel spans only in Properties', () => {
    const lines = [
        'Shader "Fixture/🎨Colors" {',
        '    Properties {',
        '        // _Fake("Comment", Color) = (0, 0, 0, 1)',
        '        /* _FakeBlock("Comment", Color) = (0, 0, 0, 1) */',
        '        _Vector("Vector", Vector) = (0, 0, 0, 1)',
        '        _Texture("_Fake(\\"Quoted\\", Color) = (0, 0, 0, 1)", 2D) = "white" {}',
        '        [HDR] _Over("HDR", Color) = (2, 0, 0, 1)',
        '        [HDR] _Valid("HDR within picker limits", Color) =',
        '            (+1., /* keep comment */ .5,',
        '             2.5e-1, 1E+0)',
        '        _Boundary("Boundary", Color) = (0, 1, 0, 0)',
        '        _Negative("Invalid", Color) = (-0.1, 0, 0, 1)',
        '        _Overflow("Invalid", Color) = (1e999, 0, 0, 1)',
        '        _MissingAlpha("Invalid", Color) = (0, 0, 1)',
        '    }',
        '    SubShader {',
        '        HLSLINCLUDE',
        '        Properties { _Code("Not ShaderLab", Color) = (0, 0, 0, 1) }',
        '        ENDHLSL',
        '    }',
        '}',
    ];
    const source = lines.join('\r\n');
    const colors = shaderColors(source);
    assert.equal(colors.length, 2);
    assert.deepEqual(colors.map(({color}) => color), [
        {red: 1, green: 0.5, blue: 0.25, alpha: 1},
        {red: 0, green: 1, blue: 0, alpha: 0},
    ]);

    const [color, boundary] = colors;
    const tuple = '(+1., /* keep comment */ .5,\r\n             2.5e-1, 1E+0)';
    assert.equal(color.start, source.indexOf(tuple));
    assert.equal(source.slice(color.start, color.end), tuple);
    assert.deepEqual(color.channels.map(({start, end}) => source.slice(start, end)), ['+1.', '.5', '2.5e-1', '1E+0']);
    assert.equal(source.slice(boundary.start, boundary.end), '(0, 1, 0, 0)');
});
