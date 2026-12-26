const assert = require('node:assert/strict');
const {test} = require('node:test');
const {findLocalBinding, renameLocalBinding} = require('../out/sourceSymbols');

test('binds local HLSL references by lexical scope and rejects unsafe renames', () => {
    const text = `float4 render(float sampleValue : TEXCOORD0) : SV_Target {
        float result = sampleValue;
        if (result > 0) {
            float result = 2;
            result += sampleValue;
            other.result = result;
        }
        for (int counter = 0; counter < 2; counter++) {
            result += counter;
            object.counter += 1;
        }
        return result + sampleValue;
    }
    float other(float sampleValue) { return sampleValue; }`;
    const segment = {offset: 17, text};
    const at = (anchor, delta = 0) => {
        const index = text.indexOf(anchor);
        assert.notEqual(index, -1, anchor);
        return segment.offset + index + delta;
    };
    const result = findLocalBinding(segment, at('result = sampleValue'));
    assert.equal(result.declaration.start, at('result = sampleValue'));
    assert.deepEqual(result.references.map(({start}) => start), [
        at('result > 0'), at('result += counter'), at('result + sampleValue')
    ]);
    const nested = findLocalBinding(segment, at('result += sampleValue'));
    assert.equal(nested.declaration.start, at('result = 2'));
    assert.deepEqual(nested.references.map(({start}) => start), [
        at('result += sampleValue'), at('= result;', 2)
    ]);
    const param = findLocalBinding(segment, at('sampleValue : TEXCOORD0'));
    assert.equal(param.kind, 'parameter');
    assert.equal(param.references.length, 3);
    assert.equal(findLocalBinding(segment, at('counter += 1')), undefined);
    assert.equal(findLocalBinding(segment, at('TEXCOORD0')), undefined);
    const loop = findLocalBinding(segment, at('counter <'));
    assert.deepEqual(loop.references.map(({start}) => start), [at('counter <'), at('counter++'), at('counter;')]);
    assert.equal(renameLocalBinding(segment, at('result >'), 'counter'), undefined);
    assert.equal(renameLocalBinding(segment, at('result >'), 'float4'), undefined);
    assert.equal(renameLocalBinding(segment, at('result >'), 'macro', new Set(['macro'])), undefined);
    assert.equal(renameLocalBinding(segment, at('result >'), 'renamed').length, 4);
    const ambiguous = {offset: 0, text: 'float f(float n) {\n#if FLAG\nreturn n;\n#endif\n}'};
    assert.equal(findLocalBinding(ambiguous, ambiguous.text.indexOf('n;')), undefined);
    assert.equal(findLocalBinding(segment, at('result >'), new Set(['result'])), undefined);
});

test('a local rename preserves an attribute or namespace with the same spelling', () => {
    const text = 'float Probe(float unroll, float N) { [unroll] for (int i = 0; i < 2; i++) { N += unroll; } return N + N::Limit; }';
    const segment = {offset:0, text};
    const location = anchor => text.indexOf(anchor);
    const attr = renameLocalBinding(segment, location('unroll,'), 'TextureCoordinate');
    assert.deepEqual(attr.map(({start}) => start), [location('unroll,'), location('unroll;')]);
    const namespace = renameLocalBinding(segment, location('N)'), 'total');
    assert.deepEqual(namespace.map(({start}) => start), [location('N)'), location('N +='), location('N + N::')]);
    assert.equal(renameLocalBinding(segment, location('N)'), 'Texture2DArray'), undefined);
    assert.equal(renameLocalBinding(segment, location('N)'), 'operator'), undefined);
    const invalid = {offset:0, text:'float Probe(float value) { return value); }'};
    assert.equal(findLocalBinding(invalid, invalid.text.indexOf('value')), undefined);
});
