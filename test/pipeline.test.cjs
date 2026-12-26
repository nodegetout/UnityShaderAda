const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { readPipelineContext } = require('../out/pipeline');

test('summarizes serialized pipeline settings and verifies known SRP asset scripts', async t => {
  const project = await fs.mkdtemp(path.join(os.tmpdir(), 'unity-pipeline-'));
  t.after(() => fs.rm(project, { recursive: true, force: true }));
  const editorIncludes = path.join(project, 'Editor', 'CGIncludes');
  const assetGuids = ['1', '2', '3', '4'].map(char => char.repeat(32));
  const scriptGuids = ['a', 'b', 'c'].map(char => char.repeat(32));
  const assetRef = guid => '{fileID: 11400000, guid: ' + guid + ', type: 2}';

  async function write(relative, text) {
    const destination = path.join(project, relative);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.writeFile(destination, text);
  }

  async function asset(name, index) {
    const file = 'Assets/Rendering/' + name + '.asset';
    await write(file + '.meta', 'fileFormatVersion: 2\nguid: ' + assetGuids[index] + '\n');
    await write(file, 'MonoBehaviour:\n  m_Script: {fileID: 11500000, guid: ' + scriptGuids[index] + ', type: 3}\n');
  }

  assert.equal(await readPipelineContext(project), 'Graphics default — unknown');
  await write('ProjectSettings/ProjectVersion.txt', 'm_EditorVersion: 2022.3.62f3\n');
  await write('ProjectSettings/GraphicsSettings.asset', 'GraphicsSettings:\n  m_CustomRenderPipeline: {fileID: 0}\n');
  assert.equal(await readPipelineContext(project), 'Graphics default — Built-in');
  await write('ProjectSettings/ProjectVersion.txt', 'm_EditorVersion: 7000.0.0b2\n');
  assert.equal(await readPipelineContext(project), 'Graphics default — no asset assigned');

  await Promise.all([
    asset('Balanced', 0),
    asset('Cinema', 1),
    asset('Project Pipeline', 2),
    write('Editor/PackageManager/BuiltInPackages/com.unity.render-pipelines.universal/Runtime/Data/UniversalRenderPipelineAsset.cs.meta',
      'fileFormatVersion: 2\nguid: ' + scriptGuids[0] + '\n'),
    write('Packages/com.unity.render-pipelines.high-definition/Runtime/RenderPipeline/HDRenderPipelineAsset.cs.meta',
      'fileFormatVersion: 2\nguid: ' + scriptGuids[1] + '\n'),
    write('ProjectSettings/GraphicsSettings.asset',
      'GraphicsSettings:\n  m_CustomRenderPipeline: ' + assetRef(assetGuids[0]) + '\n'),
    write('ProjectSettings/QualitySettings.asset', [
      'QualitySettings:',
      '  m_CurrentQuality: 1',
      '  m_QualitySettings:',
      '  - serializedVersion: 2',
      '    name: Low',
      '    customRenderPipeline: {fileID: 0}',
      '    excludedTargetPlatforms:',
      '    - Android',
      '  - name: High',
      '    customRenderPipeline: ' + assetRef(assetGuids[1]),
      '  - serializedVersion: 2',
      '    name: Custom',
      '    customRenderPipeline: ' + assetRef(assetGuids[2]),
      '  - serializedVersion: 2',
      '    name: Missing',
      '    customRenderPipeline: ' + assetRef(assetGuids[3]),
      '  m_PerPlatformDefaultQuality:',
      '    Standalone: 1',
    ].join('\n')),
  ]);

  const expected = [
    'Graphics default — URP (Balanced)',
    'Low — Graphics default',
    'High — HDRP (Cinema)',
    'Custom — unidentified SRP (Project Pipeline, ' + assetGuids[2] + ')',
    'Missing — unresolved asset ' + assetGuids[3],
  ];
  assert.equal(await readPipelineContext(project, editorIncludes), expected.join(' · '));
  expected[0] = 'Graphics default — unidentified SRP (Balanced, ' + assetGuids[0] + ')';
  assert.equal(await readPipelineContext(project), expected.join(' · '));

  await write('ProjectSettings/GraphicsSettings.asset', 'GraphicsSettings:\n  m_CustomRenderPipeline: {fileID: 0}\n');
  assert.match(await readPipelineContext(project), /^Graphics default — no asset assigned · Low — Graphics default · High — HDRP/);
});
