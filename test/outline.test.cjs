const {test} = require('node:test');
const assert = require('node:assert/strict');
const {TextDocument} = require('vscode-languageserver-textdocument');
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
