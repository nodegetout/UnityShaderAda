const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { resolveInclude } = require('../out/includes');

test('resolves project, editor and package includes using the active sources', async t => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'unity-includes-'));
  t.after(() => fs.rm(workspace, { recursive: true, force: true }));
  const project = path.join(workspace, 'Game');
  const source = path.join(project, 'Assets', 'Shaders', 'Example.shader');
  const editorIncludes = path.join(workspace, 'Editor', 'CGIncludes');

  async function write(file, content = '') {
    const destination = path.resolve(project, file);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.writeFile(destination, content);
    return destination;
  }

  const relative = await write('Assets/Shaders/Common.hlsl');
  const shared = await write('Assets/Common.hlsl');
  const builtin = await write(path.join(editorIncludes, 'UnityCG.cginc'));
  const embedded = await write('Packages/com.example.embedded/Shader.hlsl');
  const local = await write('../Local Package/Shader.hlsl');
  const manifestLocal = await write('../Manifest Package/Shader.hlsl');
  const editorPackages = path.join(editorIncludes, '..', 'PackageManager', 'BuiltInPackages');
  const editorPackage = path.join(editorPackages, 'com.example.editor');
  const editorShader = await write(path.join(editorPackage, 'ShaderLibrary', 'Core.hlsl'));
  await write(path.join(editorPackage, 'package.json'), JSON.stringify({
    name: 'com.example.editor',
    version: '17.7.0',
  }));
  const mismatchedEditor = path.join(editorPackages, 'com.example.editor-mismatch');
  await write(path.join(mismatchedEditor, 'ShaderLibrary', 'Core.hlsl'));
  await write(path.join(mismatchedEditor, 'package.json'), JSON.stringify({
    name: 'com.example.editor-mismatch',
    version: '17.6.0',
  }));
  const cache = 'Library/PackageCache';
  const registry = await write(cache + '/com.example.registry@1.0.0/Shader.hlsl');
  await write(cache + '/com.example.registry@1.1.0/Shader.hlsl');
  await write(cache + '/com.example.registry@1.1.0/Other.hlsl');
  const opaque = await write(cache + '/com.example.opaque@123456789abc/Shader.hlsl');
  await write(cache + '/com.example.opaque@123456789abc/package.json', JSON.stringify({
    name: 'com.example.opaque',
    version: '2.0.0',
  }));
  await write(cache + '/com.example.opaque@123456789abd/package.json', JSON.stringify({
    name: 'com.example.opaque',
    version: '1.0.0',
  }));
  const legacy = await write(cache + '/com.example.unlocked@1.0.0/Shader.hlsl');
  await write(cache + '/com.example.unlocked@2.0.0/Other.hlsl');
  await write(cache + '/com.example.range@2.0.0/Shader.hlsl');
  await write(cache + '/com.example.editor@17.7.0/ShaderLibrary/Core.hlsl');
  const git = await write(cache + '/com.example.git@abcdef123456/Shader.hlsl');
  await write(cache + '/com.example.git@deadbeef1234/Shader.hlsl');
  await write('Packages/packages-lock.json', JSON.stringify({
    dependencies: {
      'com.example.embedded': { source: 'registry', version: '1.0.0' },
      'com.example.local': { source: 'local', version: 'file:../../Local Package' },
      'com.example.registry': { source: 'registry', version: '1.0.0' },
      'com.example.editor': { source: 'builtin', version: '17.7.0' },
      'com.example.editor-mismatch': { source: 'builtin', version: '17.7.0' },
      'com.example.opaque': { source: 'registry', version: '2.0.0' },
      'com.example.git': {
        source: 'git',
        version: 'https://example.com/package.git',
        hash: 'abcdef123456abcdef123456abcdef123456abcd',
      },
    },
  }));
  await write('Packages/manifest.json', JSON.stringify({
    dependencies: {
      'com.example.manifestlocal': 'file:../../Manifest%20Package',
      'com.example.unlocked': '1.0.0',
      'com.example.range': '^2.0.0',
      'com.example.opaque': '2.0.0',
    },
  }));

  const resolve = specifier => resolveInclude(specifier, source, project, editorIncludes);
  assert.equal(await resolve('Common.hlsl'), relative);
  assert.equal(await resolve('../Common.hlsl'), shared);
  assert.equal(await resolve('Assets\\Common.hlsl'), shared);
  assert.equal(await resolve('UnityCG.cginc'), builtin);
  assert.equal(await resolveInclude('UnityCG.cginc', source, project), undefined);
  assert.equal(await resolve('Packages/com.example.embedded/Shader.hlsl'), embedded);
  assert.equal(await resolve('Packages/com.example.local/Shader.hlsl'), local);
  assert.equal(await resolve('Packages/com.example.manifestlocal/Shader.hlsl'), manifestLocal);
  assert.equal(await resolve('Packages/com.example.registry/Shader.hlsl'), registry);
  assert.equal(await resolve('Packages/com.example.registry/Other.hlsl'), undefined);
  assert.equal(await resolve('Packages/com.example.opaque/Shader.hlsl'), opaque);
  assert.equal(await resolve('Packages/com.example.git/Shader.hlsl'), git);
  const editorInclude = 'Packages/com.example.editor/ShaderLibrary/Core.hlsl';
  assert.equal(await resolve(editorInclude), editorShader);
  assert.equal(await resolveInclude(editorInclude, source, project), undefined);
  assert.equal(await resolve('Packages/com.example.editor-mismatch/ShaderLibrary/Core.hlsl'), undefined);
  assert.equal(await resolve('Packages/com.example.unlocked/Shader.hlsl'), undefined);
  assert.equal(await resolve('Packages/com.example.embedded'), undefined);
  assert.equal(await resolve('Missing.hlsl'), undefined);

  const nested = await write(cache + '/com.example.registry@1.0.0/Nested.hlsl');
  assert.equal(await resolveInclude('Nested.hlsl', registry, project), nested);

  await write(cache + '/com.example.opaque@123456789abe/package.json', JSON.stringify({
    name: 'com.example.opaque',
    version: '2.0.0',
  }));
  assert.equal(await resolve('Packages/com.example.opaque/Shader.hlsl'), undefined);

  await fs.unlink(path.join(project, 'Packages', 'packages-lock.json'));
  assert.equal(await resolve('Packages/com.example.unlocked/Shader.hlsl'), legacy);
  assert.equal(await resolve('Packages/com.example.unlocked/Other.hlsl'), undefined);
  assert.equal(await resolve('Packages/com.example.range/Shader.hlsl'), undefined);
  assert.equal(await resolve('Packages/com.example.opaque/Shader.hlsl'), undefined);
  assert.equal(await resolve(editorInclude), undefined);
});
