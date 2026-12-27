const assert = require('node:assert/strict');
const {mkdtemp, mkdir, rm, unlink, writeFile} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {test} = require('node:test');
const {completeInclude} = require('../out/includeCompletion');
const {configuredIncludePaths, resolveInclude} = require('../out/includes');

async function fixture(t) {
    const root = await mkdtemp(path.join(tmpdir(), 'shaderada-custom-include-'));
    t.after(() => rm(root, {recursive: true, force: true}));
    const project = path.join(root, 'Game');
    const source = path.join(project, 'Assets', 'Shaders', 'Demo.shader');
    const editor = path.join(root, 'Editor', 'CGIncludes');
    const first = path.join(project, 'External Headers');
    const second = path.join(root, 'Shared');
    async function put(relative) {
        const name = path.resolve(project, relative);
        await mkdir(path.dirname(name), {recursive: true});
        await writeFile(name, '');
        return name;
    }
    await put(source);
    const extras = configuredIncludePaths(['Missing', first, first, '../Shared', second], project);
    return {
        project, source, editor, first, second, put,
        resolve: name => resolveInclude(name, source, project, editor, extras),
        complete: prefix => completeInclude(prefix, source, project, editor, extras)
    };
}

test('resolves configured entries against their base and normalizes duplicate paths in declaration order', () => {
    const base = path.resolve('Game');
    const absolute = path.resolve('Shared');
    const configuration = [
        '', '  ', null, 7, {}, '\0bad', 'Shaders/Third Party', '../Shared',
        'Shaders/./Third Party', absolute, 'C:drive-relative'
    ];
    if (process.platform !== 'win32') configuration.push('C:\\foreign\\Includes', '\\\\server\\share');
    assert.deepEqual(configuredIncludePaths(configuration, base),
        [path.join(base, 'Shaders', 'Third Party'), absolute]);
    assert.deepEqual(configuredIncludePaths('Shaders', base), []);
    assert.deepEqual(configuredIncludePaths(undefined, base), []);
});

test('looks in the source directory, Editor, then configured roots in order', async t => {
    const {source, editor, first, second, put, resolve} = await fixture(t);
    const paths = await Promise.all([path.dirname(source), editor, first, second]
        .map(root => put(path.join(root, 'Common.hlsl'))));
    for (const selected of paths) {
        assert.equal(await resolve('Common.hlsl'), selected);
        await unlink(selected);
    }
    assert.equal(await resolve('Common.hlsl'), undefined);
});

test('keeps explicitly rooted and parent-relative paths terminal even when extras contain lookalikes', async t => {
    const {put, first, editor, resolve, complete} = await fixture(t);
    const asset = await put('Assets/Shared.hlsl');
    const packageFile = await put('Packages/com.example.shaders/PackageHeader.hlsl');
    await put(path.join(first, 'Assets', 'FakeAsset.hlsl'));
    await put(path.join(first, 'Packages', 'com.example.shaders', 'FakePackage.hlsl'));
    await put(path.join(first, '..', 'FakeParent.hlsl'));
    await put(path.join(editor, '..', 'FakeParent.hlsl'));
    assert.equal(await resolve('Assets\\Shared.hlsl'), asset);
    assert.equal(await resolve('Packages/com.example.shaders/PackageHeader.hlsl'), packageFile);
    assert.equal(await resolve('../Shared.hlsl'), asset);
    assert.equal(await resolve('Assets/FakeAsset.hlsl'), undefined);
    assert.equal(await resolve('Packages/com.example.shaders/FakePackage.hlsl'), undefined);
    assert.equal(await resolve('../FakeParent.hlsl'), undefined);
    assert.equal(await resolve('Packages/com.example.shaders/../FakePackage.hlsl'), undefined);
    assert.deepEqual(await complete('Assets/Fake'), []);
    assert.deepEqual(await complete('Packages/com.example.shaders/Fake'), []);
    assert.deepEqual(await complete('..\\Fake'), []);
    assert.deepEqual(await complete('../Shar'), ['Shared.hlsl']);
});

test('completes files and nested folders across configured roots with sorted unique suggestions', async t => {
    const {put, editor, first, second, complete} = await fixture(t);
    await Promise.all([
        put('Assets/Shaders/Library/Shared.hlsl'),
        put(path.join(editor, 'Library', 'Shared.hlsl')),
        put(path.join(first, 'Library', 'Shared.hlsl')),
        put(path.join(second, 'Library', 'Shared.hlsl')),
        put(path.join(first, 'Library', 'Lighting.hlsl')),
        put(path.join(second, 'Library', 'LightMode', 'Detail.hlsl')),
        put(path.join(second, 'Library', 'Math.hlsl'))
    ]);
    assert.deepEqual(await complete('Lib'), ['Library/']);
    assert.deepEqual(await complete('Library/'), ['LightMode/', 'Lighting.hlsl', 'Math.hlsl', 'Shared.hlsl']);
    assert.deepEqual(await complete('Library\\Light'), ['LightMode/', 'Lighting.hlsl']);
    assert.deepEqual(await complete('Library/LightMode/D'), ['Detail.hlsl']);
    assert.deepEqual(await complete('Library/Missing/'), []);
});
