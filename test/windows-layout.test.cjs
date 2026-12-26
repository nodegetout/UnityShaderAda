const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {windowsEditorIncludes} = require('../out/hub');

test('finds old and modern Windows Unity include layouts for the requested Editor build', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ada-windows-'));
    t.after(() => fs.rm(root, {recursive: true, force: true}));
    const old = path.join(root, '2022.3.62f3', 'Editor', 'Data', 'CGIncludes');
    const latest = path.join(root, '6000.7.1f1', 'Editor', 'Data', 'Resources', 'CGIncludes');
    await fs.mkdir(old, {recursive: true});
    await fs.mkdir(latest, {recursive: true});
    assert.equal(await windowsEditorIncludes('2022.3.62f3', root), old);
    assert.equal(await windowsEditorIncludes('6000.7.1f1', root), latest);
    assert.equal(await windowsEditorIncludes('7000.0.0b2', root), undefined);
});
