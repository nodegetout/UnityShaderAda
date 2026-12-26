const assert = require('node:assert/strict');
const { mkdir, mkdtemp, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { readEditorVersion } = require('../out/editor');

test('reads the full Unity Editor version from ProjectVersion.txt', async (context) => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'unity-editor-version-'));
  context.after(() => rm(projectRoot, { recursive: true, force: true }));

  assert.equal(await readEditorVersion(projectRoot), undefined);

  const settings = join(projectRoot, 'ProjectSettings');
  await mkdir(settings);
  const versionFile = join(settings, 'ProjectVersion.txt');

  await writeFile(versionFile, 'm_EditorVersionWithRevision: 6000.0.1b3 (abcdef)\n');
  assert.equal(await readEditorVersion(projectRoot), undefined);

  await writeFile(
    versionFile,
    '\uFEFFm_EditorVersion: 6000.0.1b3  \r\nm_EditorVersionWithRevision: 6000.0.1b3 (abcdef)\r\n',
  );
  assert.equal(await readEditorVersion(projectRoot), '6000.0.1b3');
});
