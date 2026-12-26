const {test} = require('node:test');
const assert = require('node:assert/strict');
const {mkdir, mkdtemp, rm, symlink, writeFile} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {indexShaderRefactoring, canRenameShaderSource} = require('../out/shaderRefactorIndex');

test('indexes current drafts and resolved packages while rejecting external or cached rename edits', async t => {
    const temp = await mkdtemp(path.join(tmpdir(), 'ada-rename-'));
    t.after(() => rm(temp, {recursive: true, force: true}));
    const root = path.join(temp, 'Project');
    async function write(file, text) {
        await mkdir(path.dirname(file), {recursive: true});
        await writeFile(file, text);
        return file;
    }

    const asset = await write(path.join(root, 'Assets/Local.shader'), 'Shader "Fixture/Disk" {}');
    const embedded = await write(path.join(root, 'Packages/com.fixture.embedded/Inside.shader'), 'Shader "Fixture/Embedded" {}');
    const outside = await write(path.join(temp, 'Other/Outside.shader'), 'Shader "Fixture/External" { Fallback "Fixture/Draft" }');
    const folderLink = path.join(root, 'Assets/FolderLink');
    await symlink(path.dirname(outside), folderLink, 'junction');
    const cache = await write(path.join(root, 'Library/PackageCache/com.fixture.registry@1.0.0/Cache.shader'),
        'Shader "Fixture/Registry" { Fallback "Fixture/Draft" }');
    await write(path.join(root, 'Packages/packages-lock.json'),
        JSON.stringify({dependencies: {'com.fixture.registry': {source: 'registry', version: '1.0.0'}}}));

    const index = await indexShaderRefactoring(root, undefined,
        [{file: asset, text: 'Shader "Fixture/Draft" {}', version: 4}], () => false, true);
    assert.deepEqual(index.files.flatMap(file => file.uses.filter(use => use.declaration).map(use => use.name)),
        ['Fixture/Draft', 'Fixture/Registry', 'Fixture/Embedded']);
    assert.equal(index.files.find(file => file.file === asset).version, 4);
    assert.equal(await canRenameShaderSource(root, asset), true);
    assert.equal(await canRenameShaderSource(root, embedded), true);
    assert.equal(await canRenameShaderSource(root, cache), false);
    assert.equal(await canRenameShaderSource(root, path.join(folderLink, 'Outside.shader')), false);
    assert.equal(await canRenameShaderSource(root, outside), false);
});
