const assert = require('node:assert/strict');
const {test} = require('node:test');
const {csharpShaderNames, csharpShaderNameCompletion, encodeCsharpShaderName} = require('../out/csharpShaderNames');

test('resolves only supported Shader.Find literals and returns quote-free UTF-16 ranges', () => {
    const source = [
        'using UnityEngine;',
        '// 🧪 Shader.Find("Comment")',
        'var a = Shader.Find("Custom/\\u0053ky");',
        'var b = global::UnityEngine.Shader.Find(@"Quo""ted/\\Name");',
        'var c = UnityEngine /* gap */ .Shader.Find("Package/Fog");',
        'var d = Shader.Find("Dynamic/" + n);',
        'var e = Shader.Find($"Interpolated/{name}");',
        'var f = $"Embedded/{Shader.Find("Ignore") }";',
        'var g = """ Shader.Find("Raw") """;',
        'var h = Some.UnityEngine.Shader.Find("DifferentNamespace");',
        'var open = Shader.Find("Partial',
        'var empty = Shader.Find("");',
        'var dynamic = Shader.Find(name);',
    ].join('\n');
    assert.deepEqual(csharpShaderNames(source).map(({name, start, end, style}) => [
        name, source.slice(start, end), style
    ]), [
        ['Custom/Sky', 'Custom/\\u0053ky', 'regular'],
        ['Quo"ted/\\Name', 'Quo""ted/\\Name', 'verbatim'],
        ['Package/Fog', 'Package/Fog', 'regular'],
    ]);
    const empty = source.indexOf('Shader.Find("")') + 'Shader.Find("'.length;
    assert.deepEqual(csharpShaderNameCompletion(source, empty),
        {prefix: '', start: empty, end: empty, style: 'regular'});
    const partial = source.indexOf('Partial');
    assert.deepEqual(csharpShaderNameCompletion(source, partial + 4),
        {prefix: 'Part', start: partial, end: partial + 7, style: 'regular'});
    const quote = source.indexOf('Quo""ted');
    assert.equal(csharpShaderNameCompletion(source, quote + 'Quo""'.length).prefix, 'Quo"');
    assert.equal(encodeCsharpShaderName('Quo"ted/\\Name', 'regular'), 'Quo\\"ted/\\\\Name');
    assert.equal(encodeCsharpShaderName('Quo"ted/\\Name', 'verbatim'), 'Quo""ted/\\Name');
    for (const program of [
        'Shader.Find("MissingUsing")',
        'using UnityEngine; class Shader {} Shader.Find("LocalType");',
        'using UnityEngine; var Shader = camera; Shader.Find("LocalVariable");',
        'using UnityEngine; using Shader = Other.Shader; Shader.Find("Alias");',
    ]) assert.deepEqual(csharpShaderNames(program), []);
});
