const assert = require('node:assert/strict');
const {test} = require('node:test');
const {shaderLabUses, shaderUseAt, sameShaderIdentity, renamedIdentity} = require('../out/shaderRefactoring');

test('targets complete Shader families and named Pass occurrences without grabbing sibling shaders', () => {
    const source = `Shader "Hidden/Example" {
        SubShader { Pass { Name "forward" } UsePass "Other/Example/FORWARD" }
        SubShader { Pass { Name "Forward" } UsePass "Hidden/Example/forward" }
        Fallback "Other/Example"
    }`;
    const uses = shaderLabUses(source);
    const identity = {kind: 'pass', name: 'Hidden/Example/FORWARD'};
    const pass = uses.filter(use => sameShaderIdentity(use, identity));
    assert.equal(pass.length, 3);
    assert.equal(pass.filter(use => use.declaration).length, 2);
    assert.deepEqual(pass.map(use => source.slice(use.start, use.end)), ['forward', 'Forward', 'forward']);

    const prefix = source.indexOf('Hidden/Example/forward');
    assert.equal(shaderUseAt(uses, prefix + 2).name, 'Hidden/Example');
    assert.equal(shaderUseAt(uses, prefix + 'Hidden/Example/'.length + 2).name, identity.name);
    assert.deepEqual(renamedIdentity(identity, 'DepthOnly'), {kind: 'pass', name: 'Hidden/Example/DEPTHONLY'});
    assert.deepEqual(renamedIdentity({kind: 'shader', name: 'Hidden/Example'}, 'New/Shader'),
        {kind: 'shader', name: 'New/Shader'});
    for (const invalid of ['', 'Leading/Pass', 'Space ', 'Quote"', 'New\nLine']) {
        assert.equal(renamedIdentity(identity, invalid), undefined, invalid);
    }
});
