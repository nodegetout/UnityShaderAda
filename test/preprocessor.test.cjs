const assert = require('node:assert/strict');
const {test} = require('node:test');
const {analyzePreprocessor, unknownMacro, unityVariadicMacroIssues} = require('../out/preprocessor');

test('evaluates active shader branches, snapshots include macros, and preserves offsets', async () => {
    const source = [
        '#define SCALE 1 + 2',
        '#if defined(FEATURE) && SCALE * 3 == 7',
        'float win;',
        '#include "child.hlsl"',
        '#elif OTHER',
        '#include "unreachable.hlsl"',
        '#else',
        'float lost; // 😄',
        '#endif',
        '#if CHILD == 4 && !defined(MISSING)',
        'float child;',
        '#endif',
        '#define Call(x) (x)',
        '#if Call(MAYBE)',
        '#define AMBIGUOUS 1',
        'float possibleFirst;',
        '#else',
        'float possibleSecond;',
        '#endif',
        '#if defined(AMBIGUOUS)',
        'float stillPossible;',
        '#endif',
        '#undef FEATURE',
        '#ifdef FEATURE',
        'float stale;',
        '#endif',
    ].join('\r\n');
    const includes = [];
    const result = await analyzePreprocessor(source, new Map([['FEATURE','1'], ['MAYBE',unknownMacro]]), async (specifier, offset, macros) => {
        includes.push(specifier);
        assert.equal(source[offset], '#');
        assert.equal(macros.get('SCALE'), '1 + 2');
        return new Map([...macros, ['CHILD','4']]);
    }, source.indexOf('float child'));
    assert.deepEqual(includes, ['child.hlsl']);
    assert.equal(result.text.length, source.length);
    assert.equal(result.macrosAtOffset.get('CHILD'), '4');
    for (const name of ['win','child','possibleFirst','possibleSecond','stillPossible']) {
        assert.equal(result.text.indexOf('float ' + name), source.indexOf('float ' + name));
    }
    for (const name of ['lost','stale']) {
        assert.ok(!result.text.includes('float ' + name));
        const index = source.indexOf('float ' + name);
        assert.ok(result.inactive.some(({start,end}) => start <= index && index < end));
    }
    assert.ok(!result.text.includes('#define AMBIGUOUS'));
    assert.equal(result.macros.get('AMBIGUOUS'), unknownMacro);
    assert.ok(!result.macros.has('FEATURE'));
});

test('Unity macro syntax diagnostics select only active parameter ellipses', async () => {
    const source = ['#define BODY(x) ...', '#if 0', '#define SKIPPED(...) 4', '#endif',
        '#if SHADER_API_METAL', '#define UNSURE(x, ...) x', '#endif',
        '// 🎨', '#define BAD(x, \\', '    ...) x', '#define BAD_NAMED(values...) values'].join('\r\n');
    const diagnostics = await unityVariadicMacroIssues(source, 11);
    assert.deepEqual(diagnostics.map(issue => ({
        text: source.slice(issue.start - 11, issue.end - 11),
        index: issue.start - 11
    })), [{text: '...', index: source.indexOf('...) x', source.indexOf('#define BAD'))},
        {text: '...', index: source.lastIndexOf('...')}]);
});
