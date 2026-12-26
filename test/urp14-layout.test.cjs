const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {resolveInclude} = require('../out/includes');

test('Unity 2022 macOS resolves the locked URP version from its Editor resource directory', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ada-urp14-layout-'));
    t.after(() => fs.rm(root, {recursive: true, force: true}));
    const id = 'com.unity.render-pipelines.universal';
    const specifier = 'Packages/' + id + '/ShaderLibrary/Core.hlsl';
    const editor = path.join(root, 'Editor/Unity.app/Contents');
    const packages = 'PackageManager/BuiltInPackages/';
    const project = path.join(root, 'project');
    async function write(relative, content) {
        const file = path.join(root, relative);
        await fs.mkdir(path.dirname(file), {recursive: true});
        await fs.writeFile(file, content);
        return file;
    }
    await write('Editor/Unity.app/Contents/' + packages + id + '/package.json',
        JSON.stringify({name: id, version: '14.0.11'}));
    await write('Editor/Unity.app/Contents/Resources/' + packages + id + '/package.json',
        JSON.stringify({name: id, version: '14.0.12'}));
    const include = await write('Editor/Unity.app/Contents/Resources/' + packages + id + '/ShaderLibrary/Core.hlsl', '');
    const source = path.join(project, 'Assets/Example.shader');
    function lock(version) {
        return write('project/Packages/packages-lock.json', JSON.stringify({
            dependencies: {[id]: {source: 'builtin', version}}
        }));
    }
    await lock('14.0.12');
    assert.equal(await resolveInclude(specifier, source, project, path.join(editor, 'CGIncludes')), include);
    await lock('14.0.10');
    assert.equal(await resolveInclude(specifier, source, project, path.join(editor, 'CGIncludes')), undefined);
});
