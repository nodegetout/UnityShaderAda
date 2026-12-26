const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {macEditorIncludes} = require('../out/hub');
test('finds the registered matching editor on an external volume', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ada-hub-'));
    t.after(() => fs.rm(root,{recursive:true,force:true}));
    const app = path.join(root,'external/Unity.app');
    const folder = path.join(app,'Contents/CGIncludes');
    await fs.mkdir(folder,{recursive:true});
    const registry = path.join(root,'editors-v2.json');
    await fs.writeFile(registry, JSON.stringify({data:[{version:'2022.3.62f3',location:[app]}]}));
    assert.equal(await macEditorIncludes('2022.3.62f3',registry,root),folder);
    assert.equal(await macEditorIncludes('2022.3.60f1',registry,root),undefined);
});
