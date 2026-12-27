const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {hlslFunctionSelection, hlslPrograms, indexHlslFunction} = require('../out/hlslFunctionIndex');

function fixture(inner) {
    const file = path.resolve('fixture', 'NamespaceFallback.compute');
    const text = [
        '// 🎨 UTF-16 locations',
        'namespace A { namespace B {',
        '    float Shade(float value) { return value + 1; }',
        '} }',
        'namespace Outer {',
        ...inner,
        '    float Relative() { return A::B::Shade(float(3)); }',
        '    float Absolute() { return ::A::B::Shade(float(4)); }',
        '}'
    ].join('\r\n');
    const inputs = {
        programs: hlslPrograms(file, text),
        async read(name) { return name === file ? {file, text, version: 1} : undefined; },
        resolve: async () => undefined, cancelled: () => false, editorIncludes: false
    };
    const site = marker => {
        const start = text.indexOf(marker);
        assert.ok(start >= 0, marker);
        return start + marker.indexOf('Shade');
    };
    return {
        site,
        async lookup(marker) {
            const offset = site(marker);
            const chosen = hlslFunctionSelection({text, offset: 0}, offset + 1);
            assert.ok(chosen, marker);
            return indexHlslFunction(chosen, file, inputs, 'RenamedShade');
        }
    };
}

function assertBinding(result, declaration, calls) {
    assert.ok(result && !result.ambiguous);
    assert.equal(result.definition.token.start, declaration);
    assert.ok(result.safe && !result.conflict);
    assert.deepEqual(result.occurrences.filter(site => site.kind === 'call').map(site => site.token.start), calls);
}

const root = 'Shade(float value) { return value + 1;';
const relative = 'A::B::Shade(float(3))';
const absolute = '::A::B::Shade(float(4))';

test('falls back to the root for a missing relative namespace path or function name', async () => {
    for (const inner of [
        ['namespace A { namespace Different { float Other(float x) { return x; } } }'],
        ['namespace A { namespace B { float Other(float x) { return x; } } }']
    ]) {
        const workspace = fixture(inner);
        const calls = [workspace.site(relative), workspace.site(absolute)];
        assertBinding(await workspace.lookup(relative), workspace.site(root), calls);
        assertBinding(await workspace.lookup(absolute), workspace.site(root), calls);
    }
});

test('chooses the complete relative scope and keeps absolute root references and rename independent', async () => {
    const local = 'Shade(float value) { return value + 2;';
    const workspace = fixture(['namespace A { namespace B { float ' + local + ' } } }']);
    assertBinding(await workspace.lookup(relative), workspace.site(local), [workspace.site(relative)]);
    assertBinding(await workspace.lookup(absolute), workspace.site(root), [workspace.site(absolute)]);
    assertBinding(await workspace.lookup(root), workspace.site(root), [workspace.site(absolute)]);
});

test('does not fall back after finding a same-name group, even if root has a better or only viable signature', async () => {
    const local = 'Shade(uint value) { return value + 2;';
    const conversion = fixture(['namespace A { namespace B { float ' + local + ' } } }']);
    assertBinding(await conversion.lookup(relative), conversion.site(local), [conversion.site(relative)]);
    assertBinding(await conversion.lookup(absolute), conversion.site(root), [conversion.site(absolute)]);

    const wrongArity = fixture([
        'namespace A { namespace B { float Shade(float x, float y) { return x + y; } } }'
    ]);
    const unresolved = await wrongArity.lookup(relative);
    assert.ok(!unresolved || unresolved.ambiguous);
    assertBinding(await wrongArity.lookup(absolute), wrongArity.site(root), [wrongArity.site(absolute)]);
});

test('does not produce safe rename edits if a conditional inner declaration can capture a relative call', async () => {
    const workspace = fixture([
        'namespace A { namespace B {',
        '#if SHADER_API_METAL',
        'float Shade(float value) { return value + 2; }',
        '#endif',
        '} }'
    ]);
    const indexed = await workspace.lookup(relative);
    assert.ok(!indexed || indexed.ambiguous || !indexed.safe);
    const fromDeclaration = await workspace.lookup(root);
    assert.ok(fromDeclaration && !fromDeclaration.ambiguous);
    assert.equal(fromDeclaration.safe, false);
    assert.deepEqual(fromDeclaration.occurrences.filter(site => site.kind === 'call').map(site => site.token.start),
        [workspace.site(absolute)]);
});
