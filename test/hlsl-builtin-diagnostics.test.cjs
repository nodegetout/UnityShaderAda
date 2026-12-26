const assert = require('node:assert/strict');
const {test} = require('node:test');
const {hlslArgumentIssues} = require('../out/hlslBuiltinDiagnostics');

test('reports an intrinsic arity at the call span and preserves custom signatures', () => {
    const text = 'float4 vert() { return lerp(a, b) + dot(a, b); }';
    assert.deepEqual(hlslArgumentIssues([{text, offset: 8}]), [{
        start: 8 + text.indexOf('lerp'), end: 8 + text.indexOf('lerp') + 4,
        message: 'lerp expects 3 arguments but received 2.'
    }]);
    assert.deepEqual(hlslArgumentIssues([{text, offset: 8}, {
        text: 'float lerp(float a, float b);', offset: 0
    }]), []);
});

test('does not diagnose programs whose preprocessor could change a call', () => {
    const text = 'float4 vert() { return lerp(a, b); }';
    for (const prefix of [' # include "shared.hlsl"\n', '#define PAIR a,b\n', '#ifdef FEATURE\n',
        '#pragma kernel CSMain DEFINE=7\n']) {
        assert.deepEqual(hlslArgumentIssues([{text: prefix + text, offset: 0}]), []);
    }
    assert.equal(hlslArgumentIssues([{text: '  #pragma fragment frag\n' + text, offset: 0}]).length, 1);
});
