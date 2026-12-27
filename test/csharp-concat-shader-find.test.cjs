const assert = require('node:assert/strict');
const {test} = require('node:test');
const {csharpShaderNames, csharpShaderNameCompletion, renameCsharpShaderParts} = require('../out/csharpShaderNames');
const {shaderUses} = require('../out/shaderRefactorIndex');
const {shaderUseAt} = require('../out/shaderRefactoring');

test('indexes one joined shader argument with independent UTF-16 literal spans', () => {
    const source = [
        'using UnityEngine;',
        '// 🎨',
        'var shader = Shader.Find(name: (@"Hidden/" + /* middle */ ("\\u0053ky" + @"/Day")));',
        'var exact = global::UnityEngine.Shader.Find((("Hidden/Sky/Day")));',
    ].join('\r\n');
    const [combined, exact] = csharpShaderNames(source);
    assert.equal(combined.name, 'Hidden/Sky/Day');
    assert.deepEqual(combined.parts.map(({name, start, end, style}) => [name, source.slice(start, end), style]), [
        ['Hidden/', 'Hidden/', 'verbatim'], ['Sky', '\\u0053ky', 'regular'], ['/Day', '/Day', 'verbatim'],
    ]);
    assert.equal(exact.name, combined.name);
    assert.equal(exact.parts, undefined);
    assert.deepEqual(csharpShaderNameCompletion(source, source.indexOf('ky') + 1), {
        prefix: 'Hidden/Sk', before: 'Hidden/', after: '/Day', start: combined.parts[1].start,
        end: combined.parts[1].end, style: 'regular',
    });
    const uses = shaderUses('Lookup.cs', source);
    assert.equal(uses.length, 2);
    assert.equal(shaderUseAt(uses, source.indexOf('middle')), undefined);
    for (const part of combined.parts) assert.equal(shaderUseAt(uses, part.start + 1), uses[0]);
});

test('allows completing an unfinished final operand and rejects dynamic and malformed expressions', () => {
    const unfinished = 'using UnityEngine; var looking = Shader.Find(name: ("Hidden/" + @"Co';
    assert.equal(csharpShaderNameCompletion(unfinished, unfinished.length).prefix, 'Hidden/Co');
    assert.deepEqual(csharpShaderNames(unfinished), []);
    for (const call of [
        'Shader.Find("Hidden/" + suffix)',
        'Shader.Find("Hidden/" + $"{Suffix}")',
        'Shader.Find("A" + 1)',
        'Shader.Find("A" + "B", 1)',
        'Shader.Find(name: "A" +)',
        'Shader.Find(path: "A" + "B")',
        'Other.UnityEngine.Shader.Find("A" + "B")',
        'Shader.Find("A" + "B"u8)',
    ]) {
        const source = 'using UnityEngine; ' + call + ';';
        assert.deepEqual(csharpShaderNames(source), [], call);
        assert.equal(csharpShaderNameCompletion(source, source.indexOf('"') + 1), undefined, call);
    }
});

test('renames the existing literal contents while preserving comments, delimiters and Unicode', () => {
    const source = 'UnityEngine.Shader.Find((@"X" + /* keep */ "Old") + @"/tail");';
    const [use] = csharpShaderNames(source);
    const replacement = '🎨New/Name';
    const edits = renameCsharpShaderParts(use.parts, replacement);
    let result = source;
    for (const {start, end, text} of edits.reverse()) result = result.slice(0, start) + text + result.slice(end);
    assert.equal(result, 'UnityEngine.Shader.Find((@"🎨" + /* keep */ "New") + @"/Name");');
    assert.equal(csharpShaderNames(result)[0].name, replacement);
});
