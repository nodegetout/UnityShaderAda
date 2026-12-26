const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { completeInclude } = require('../out/includeCompletion');

test('completes each include segment using the active Unity include roots', async context => {
  const project = await fs.mkdtemp(path.join(os.tmpdir(), 'unity-include-completion-'));
  context.after(() => fs.rm(project, { recursive: true, force: true }));
  const source = path.join(project, 'Assets', 'Shaders', 'Example.shader');
  const editorIncludes = path.join(project, 'Editor', 'CGIncludes');

  async function write(relative, contents = '') {
    const file = path.join(project, relative);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, contents);
  }

  await write('Assets/Shaders/Common.hlsl');
  await write('Assets/Shaders/Shared/Lighting.hlsl');
  await write('Editor/CGIncludes/UnityCG.cginc');
  await write('Packages/com.example.embedded/Embedded.hlsl');
  await write('Library/PackageCache/com.example.urp@17.0.0/ShaderLibrary/Stale.hlsl');
  await write('Library/PackageCache/com.example.urp@17.1.0/ShaderLibrary/Core.hlsl');
  await write('Library/PackageCache/com.example.unknown@17.0.0/Unknown.hlsl');
  await write('Packages/packages-lock.json', JSON.stringify({
    dependencies: {
      'com.example.urp': { source: 'registry', version: '17.1.0' },
      'com.example.unknown': { source: 'registry', version: '17.1.0' },
    },
  }));

  const complete = prefix => completeInclude(prefix, source, project, editorIncludes);
  assert.deepEqual(await complete(''), ['Assets/', 'Common.hlsl', 'Packages/', 'Shared/', 'UnityCG.cginc']);
  assert.deepEqual(await complete('Assets/Shaders/'), ['Common.hlsl', 'Shared/']);
  assert.deepEqual(await complete('Shared\\L'), ['Lighting.hlsl']);
  assert.deepEqual(await complete('Packages/com.example.'), ['com.example.embedded/', 'com.example.urp/']);
  assert.deepEqual(await complete('Packages/com.example.urp/Sh'), ['ShaderLibrary/']);
  assert.deepEqual(await complete('Packages/com.example.urp/ShaderLibrary/'), ['Core.hlsl']);
  assert.deepEqual(await complete('Packages/com.example.urp/../'), []);
  assert.deepEqual(await complete('Packages/com.example.unknown/'), []);
});
