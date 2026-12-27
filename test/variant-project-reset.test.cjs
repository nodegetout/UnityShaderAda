const assert = require('node:assert/strict');
const {mkdtemp, mkdir, realpath, rm, symlink, writeFile} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {test} = require('node:test');
const {VariantKeywordPreferences, variantProjectScope} = require('../out/variantPreferences');

async function fixture(t) {
    const scratch = await mkdtemp(path.join(tmpdir(), 'shaderada-project-reset.'));
    t.after(() => rm(scratch, {recursive: true, force: true}));
    return realpath(scratch);
}

async function projectAt(root, version = '6000.7.1f1') {
    const settings = path.join(root, 'ProjectSettings');
    await Promise.all([mkdir(settings, {recursive: true}), mkdir(path.join(root, 'Assets'), {recursive: true})]);
    await writeFile(path.join(settings, 'ProjectVersion.txt'), `m_EditorVersion: ${version}\n`);
}

test('resets only the owning project’s stored choices, including explicit None and suppressed choices', async t => {
    const scratch = await fixture(t);
    const first = path.join(scratch, 'One', 'Example');
    const second = path.join(scratch, 'Two', 'Example');
    await Promise.all([projectAt(first), projectAt(second)]);
    const firstShader = path.join(first, 'Assets', 'Example.shader');
    const secondShader = path.join(second, 'Assets', 'Example.shader');
    const [firstScope, secondScope] = await Promise.all([firstShader, secondShader]
        .map(shader => variantProjectScope(shader, [scratch])));
    assert.equal(firstScope, first);
    assert.equal(secondScope, second);

    const preferences = new VariantKeywordPreferences();
    preferences.set(firstShader + '#one', firstScope, {group: ['PREFERRED', 'SUPPRESSED']});
    preferences.set(firstShader + '#two', firstScope, {group: ''});
    preferences.set(firstShader + '#three', firstScope, null);
    preferences.set(firstShader + '#four', firstScope, {});
    preferences.set(secondShader + '#one', secondScope, {group: ['PREFERRED', 'SUPPRESSED']});
    assert.equal(preferences.resetProject(firstScope), 2);
    assert.deepEqual(preferences.get(firstShader + '#one'), {});
    assert.deepEqual(preferences.get(firstShader + '#two'), {});
    assert.equal(preferences.get(firstShader + '#three'), null);
    assert.deepEqual(preferences.get(firstShader + '#four'), {});
    assert.deepEqual(preferences.get(secondShader + '#one'), {group: ['PREFERRED', 'SUPPRESSED']});
    assert.equal(preferences.get('never-stored'), undefined);
    assert.equal(preferences.project(firstShader + '#one'), firstScope);
    assert.equal(preferences.size, 5);
    assert.equal(preferences.resetProject(firstScope), 0);
});

test('prefers the nearest Unity ProjectVersion marker over ancestor projects and deeper workspace folders', async t => {
    const scratch = await fixture(t);
    const outer = path.join(scratch, 'UnityProject');
    const nested = path.join(outer, 'Assets', 'NestedProject');
    const deepWorkspace = path.join(nested, 'Assets', 'Deep');
    await projectAt(outer, '2019.4.41f2');
    await projectAt(nested, '2022.3.62f3');
    await mkdir(deepWorkspace);
    const roots = [scratch, outer, deepWorkspace];
    assert.equal(await variantProjectScope(path.join(deepWorkspace, 'Lighting.shader'), roots), nested);
    assert.equal(await variantProjectScope(path.join(outer, 'Assets', 'Lighting.shader'), roots), outer);
});

test('uses the deepest containing workspace and respects path components in fallback', async t => {
    const scratch = await fixture(t);
    const outer = path.join(scratch, 'Workspace');
    const inside = path.join(outer, 'Nested');
    const prefixSibling = path.join(scratch, 'WorkspaceExtra');
    const directories = [inside, prefixSibling, path.join(outer, 'NestedExtra')];
    await Promise.all(directories.map(directory => mkdir(directory, {recursive: true})));
    const roots = [inside, outer];
    assert.equal(await variantProjectScope(path.join(inside, 'Color.hlsl'), roots), inside);
    assert.equal(await variantProjectScope(path.join(outer, 'NestedExtra', 'Color.hlsl'), roots), outer);
    assert.equal(await variantProjectScope(path.join(prefixSibling, 'Color.hlsl'), roots), prefixSibling);
});

test('canonicalizes an alias of a Unity project root', async t => {
    const scratch = await fixture(t);
    const root = path.join(scratch, 'Original');
    const alias = path.join(scratch, 'Alias');
    await projectAt(root);
    try {
        await symlink(root, alias, process.platform === 'win32' ? 'junction' : 'dir');
    } catch (error) {
        if (error.code === 'EPERM' || error.code === 'ENOSYS') return t.skip(error.code);
        throw error;
    }
    const native = await variantProjectScope(path.join(root, 'Assets', 'Color.hlsl'), [root]);
    const linked = await variantProjectScope(path.join(alias, 'Assets', 'Color.hlsl'), [alias]);
    assert.equal(native, root);
    assert.equal(linked, native);
});

test('discovers Unity and workspace ancestors through directory aliases below a root', async t => {
    const scratch = await fixture(t);
    const project = path.join(scratch, 'Project');
    const workspace = path.join(scratch, 'Workspace');
    const loose = path.join(workspace, 'Sources');
    const assetsAlias = path.join(scratch, 'LinkedAssets');
    const sourcesAlias = path.join(scratch, 'LinkedSources');
    const workspaceAlias = path.join(scratch, 'LinkedWorkspace');
    await Promise.all([projectAt(project), mkdir(loose, {recursive: true})]);
    try {
        const type = process.platform === 'win32' ? 'junction' : 'dir';
        await Promise.all([
            symlink(path.join(project, 'Assets'), assetsAlias, type),
            symlink(loose, sourcesAlias, type),
            symlink(workspace, workspaceAlias, type)
        ]);
    } catch (error) {
        if (error.code === 'EPERM' || error.code === 'ENOSYS') return t.skip(error.code);
        throw error;
    }
    assert.equal(await variantProjectScope(path.join(assetsAlias, 'Color.hlsl'), [scratch]), project);
    assert.equal(await variantProjectScope(path.join(sourcesAlias, 'Color.hlsl'), [workspaceAlias]), workspace);
});
