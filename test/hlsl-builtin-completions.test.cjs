const assert = require('node:assert/strict');
const {test} = require('node:test');
const {hlslBuiltinCompletions} = require('../out/hlslBuiltinReference');

test('suggests context-aware HLSL calls and semantics with exact replacement spans', () => {
    const at = input => {
        const cursor = input.indexOf('|');
        const source = input.replace('|', '');
        return {source, items: hlslBuiltinCompletions(source, cursor)};
    };

    const partial = at('float f() { return le|rx; }');
    const [lerp] = partial.items;
    assert.equal(lerp.label, 'lerp');
    assert.equal(lerp.kind, 'intrinsic');
    assert.equal(lerp.insertText, 'lerp($' + '{1:x}, $' + '{2:y}, $' + '{3:s})');
    assert.equal(lerp.snippet, true);
    assert.equal(partial.source.slice(lerp.start, lerp.end), 'lerx');

    for (const source of ['le|rp (a,b,s)', 'le|rp /* gap */ (a,b,s)', 'le| (a,b,s)']) {
        const item = at(source).items.find(entry => entry.label === 'lerp');
        assert.equal(item.insertText, 'lerp');
        assert.equal(item.snippet, false);
    }

    const input = at('struct V { float4 p : TeXco|ORD3; };');
    assert.ok(input.items.some(entry => entry.label === 'TEXCOORD0' && !entry.snippet && entry.kind === 'semantic'));
    assert.ok(input.items.every(entry => input.source.slice(entry.start, entry.end) === 'TeXcoORD3'));
    const output = at('float4 Frag() : sv_ta|').items;
    assert.ok(output.some(entry => entry.label === 'SV_Target0'));
    assert.ok(output.every(entry => entry.kind === 'semantic'));
    assert.ok(at('float3 p : |;').items.some(entry => entry.label === 'POSITION'));
    assert.ok(at('float3 p[2] : TeX|;').items.some(entry => entry.label === 'TEXCOORD1'));

    const ternary = at('return isValid ? x : le|;').items;
    assert.ok(ternary.some(entry => entry.label === 'lerp' && entry.kind === 'intrinsic'));
    assert.ok(ternary.every(entry => entry.kind !== 'semantic'));

    for (const invalid of [
        '// le|rp', '/* le|rp */', '"le|rp"', '#define REPLACEMENT le|rp',
        ['// continued ' + String.fromCharCode(92), '    le|rp'].join('\n'),
        '#define MULTI \\\n    le|rp', 'obj.le|rp', 'Name::le|rp', 'pointer->le|rp', 'Ns:: |',
    ]) assert.deepEqual(at(invalid).items, [], invalid);

    assert.deepEqual(hlslBuiltinCompletions('foo', -1), []);
    assert.deepEqual(hlslBuiltinCompletions('foo', 4), []);
});
