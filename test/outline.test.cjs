const {test} = require('node:test');
const assert = require('node:assert/strict');
const {TextDocument} = require('vscode-languageserver-textdocument');
const {SymbolKind} = require('vscode-languageserver/node');
const {shaderOutline} = require('../out/outline');

test('outline nests named passes and program blocks under the actual ShaderLab declarations', () => {
    const source = `Shader "Samples/Outline" {
    Properties {}
    SubShader {
        Pass { Name "Forward"
            HLSLPROGRAM
            // "Name" is not a Pass label in HLSL.
            ENDHLSL
        }
        Pass { Name "ShadowCaster"
            CGPROGRAM
            ENDCG
        }
    }
}`;
    const doc = TextDocument.create('file:///outline.shader', 'shaderlab', 0, source);
    const [shader] = shaderOutline(doc);
    assert.equal(shader.name, 'Shader Samples/Outline');
    assert.deepEqual(shader.children.map(symbol => symbol.name), ['Properties', 'SubShader']);
    const passes = shader.children[1].children;
    assert.deepEqual(passes.map(symbol => symbol.name), ['Pass Forward', 'Pass ShadowCaster']);
    assert.deepEqual(passes.map(symbol => symbol.children[0].name), ['HLSLPROGRAM', 'CGPROGRAM']);
    assert.equal(doc.getText(passes[1].selectionRange), 'Pass');
});

test('groups declarations by lexical namespace, including nested and reopened blocks with exact ranges', () => {
    const source = [
        '#define DUMMY namespace Directive { typedef float Nope; }',
        '// 🎨 namespace Comment { typedef float Ghost; }',
        'typedef vector<float, 2> Pair;',
        'namespace Outer {',
        '    typedef ::Pair Alias;',
        '    namespace Inner {',
        '        typedef float Values[3];',
        '        struct Payload { float field; float Method() { return field; } };',
        '        Alias Helper() { return 0; }',
        '    }',
        '}',
        'namespace Outer { typedef float Alias; }',
        'namespace Different { typedef float Alias; }',
        'float Root() { return 0; }',
    ].join('\r\n');
    for (const extension of ['.hlsl', '.cginc', '.hlsli', '.hlslinc', '.compute']) {
        const doc = TextDocument.create('file:///outline' + extension, 'hlsl', 0, source);
        const symbols = shaderOutline(doc, extension);
        assert.deepEqual(symbols.map(({name}) => name), ['Pair', 'Outer', 'Outer', 'Different', 'Root']);
        const [pair, first, second, different] = symbols;
        const [alias, inner] = first.children;
        assert.deepEqual(first.children.map(({name}) => name), ['Alias', 'Inner']);
        assert.deepEqual(inner.children.map(({name}) => name), ['Values', 'Payload', 'Helper']);
        assert.deepEqual(inner.children[1].children.map(({name}) => name), ['field', 'Method']);
        assert.equal(first.kind, SymbolKind.Namespace);
        assert.equal(pair.kind, SymbolKind.TypeParameter);
        assert.equal(alias.detail, 'typedef ::Pair');
        assert.equal(doc.getText(pair.range), 'typedef vector<float, 2> Pair;');
        assert.equal(doc.getText(inner.children[0].range), 'typedef float Values[3];');
        assert.equal(doc.getText(inner.range), source.slice(source.indexOf('namespace Inner'), source.indexOf('\r\n}\r\n')));
        assert.equal(doc.getText(second.range), 'namespace Outer { typedef float Alias; }');
        assert.equal(doc.getText(different.children[0].selectionRange), 'Alias');
        for (const symbol of [second, different, pair, alias, inner]) {
            assert.equal(doc.getText(symbol.selectionRange), symbol.name);
            assert.ok(doc.offsetAt(symbol.range.start) <= doc.offsetAt(symbol.selectionRange.start));
            assert.ok(doc.offsetAt(symbol.range.end) >= doc.offsetAt(symbol.selectionRange.end));
        }
        assert.notDeepEqual(alias.selectionRange, second.children[0].selectionRange);
    }
});

test('keeps each embedded HLSL or CG scope under its owning program', () => {
    const source = `Shader "Samples/Outline" {
    HLSLINCLUDE
    namespace Local { typedef float Shared; }
    ENDHLSL
    SubShader { Pass {
        CGPROGRAM
        namespace Local { typedef float InPass; }
        ENDCG
    } }
}`;
    const doc = TextDocument.create('file:///outline.shader', 'shaderlab', 0, source);
    const [shader] = shaderOutline(doc);
    const [shared, subshader] = shader.children;
    const [program] = subshader.children[0].children;
    assert.equal(shared.name, 'HLSLINCLUDE');
    assert.equal(program.name, 'CGPROGRAM');
    assert.equal(shared.children[0].children[0].name, 'Shared');
    assert.equal(program.children[0].children[0].name, 'InPass');
    assert.equal(doc.getText(program.children[0].range), 'namespace Local { typedef float InPass; }');
});

test('outlines ShaderLab render states at operand positions and keeps stencil commands in their block', () => {
    const source = [
        'Shader "Samples/🎨" { SubShader { Cull Off ZWrite Off ZTest Always',
        '    Pass { Name "Blend"',
        '        Blend [_Cull] [_ZWrite] /* AlphaToMask Off */ AlphaToMask On',
        '        Tags { "LightMode" = "Blend" }',
        '        Stencil { CompFront Always PassBack Keep }',
        '        Material { Cull Off }',
        '        HLSLPROGRAM',
        '        float4 ZWrite() : SV_Target { return 0; }',
        '        ENDHLSL',
        '        Offset -1, -2 // Blend Off',
        '    } } }',
    ].join('\r\n');
    const doc = TextDocument.create('file:///render-state.shader', 'shaderlab', 0, source);
    const [shader] = shaderOutline(doc);
    const [subshader] = shader.children;
    const [cull, zwrite, ztest, pass] = subshader.children;
    const [blend, alpha, tags, stencil, program, offset] = pass.children;
    assert.equal(pass.name, 'Pass Blend');
    assert.equal(tags.name, 'Tags');
    assert.equal(stencil.name, 'Stencil');
    assert.equal(program.name, 'HLSLPROGRAM');
    assert.deepEqual(program.children.map(symbol => symbol.name), ['ZWrite']);
    assert.deepEqual(pass.children.map(symbol => symbol.name),
        ['Blend', 'AlphaToMask', 'Tags', 'Stencil', 'HLSLPROGRAM', 'Offset']);
    for (const [symbol, expected] of [
        [cull, 'Cull Off'], [zwrite, 'ZWrite Off'], [ztest, 'ZTest Always'],
        [blend, 'Blend [_Cull] [_ZWrite]'], [alpha, 'AlphaToMask On'], [offset, 'Offset -1, -2'],
        [stencil.children[0], 'CompFront Always'], [stencil.children[1], 'PassBack Keep'],
    ]) {
        assert.equal(symbol.kind, SymbolKind.Property);
        assert.equal(doc.getText(symbol.range), expected);
        assert.equal(doc.getText(symbol.selectionRange), expected.split(' ')[0]);
    }
});
