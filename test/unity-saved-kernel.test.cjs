const assert = require('node:assert/strict');
const {mkdtemp, rm, stat} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {test} = require('node:test');
const {unitySavedKernel} = require('../out/unitySavedKernel');
const {requestUnityLive} = require('../out/unityLiveClient');

test('selects the only valid unconditional pragma and preserves exact kernel spelling', () => {
    const single = [
        '// 🎨 #pragma kernel Commented',
        '/* #pragma kernel AlsoCommented */',
        '#pragma kernel Run FLAG STEP=1',
        '[numthreads(1, 1, 1)] void Run() {}'
    ].join('\r\n');
    assert.equal(unitySavedKernel(single), 'Run');
    assert.equal(unitySavedKernel(single, 'Run'), 'Run');
    assert.equal(unitySavedKernel(single, 'run'), undefined);
    assert.equal(unitySavedKernel(single, 'Removed'), undefined);
    assert.equal(unitySavedKernel('#pragma kernel Run \\\r\n FLAG STEP=1'), 'Run');
});

test('requires a current exact match for multiple kernels and does not guess malformed or conditional choices', () => {
    const multiple = '#pragma kernel First\n#pragma kernel Second\n';
    assert.equal(unitySavedKernel(multiple), undefined);
    assert.equal(unitySavedKernel(multiple, 'Second'), 'Second');
    assert.equal(unitySavedKernel(multiple, 'second'), undefined);
    assert.equal(unitySavedKernel(multiple, 'OldKernel'), undefined);
    for (const [text, attempted] of [
        ['#pragma kernel Run\n#pragma kernel Run\n', 'Run'],
        ['#if FEATURE\n#pragma kernel Run\n#endif\n', 'Run'],
        ['#pragma kernel 5Wrong\n', '5Wrong'],
        ['#pragma kernel Run FLAG=', 'Run'],
        ['#pragma kernel', undefined],
        ['', undefined]
    ]) {
        assert.equal(unitySavedKernel(text), undefined, text);
        assert.equal(unitySavedKernel(text, attempted), undefined, text);
    }
});

test('rejects invalid Compute protocol requests before touching the local project or queue', async t => {
    const temp = await mkdtemp(path.join(tmpdir(), 'unity-compute-save-validation-'));
    t.after(() => rm(temp, {recursive: true, force: true}));
    const absent = path.join(temp, 'ProjectNotCreated');
    const args = {operation: 'compileCompute', assetPath: 'Assets/Saved.compute', kernel: 'Run', sourceSha256: 'a'.repeat(64)};
    for (const invalid of [
        {assetPath: 'Assets/../Escape.compute'}, {assetPath: 'Packages/Saved.compute'},
        {assetPath: 'Assets/Saved.shader'}, {assetPath: 'Assets/Saved.compute.bak'},
        {kernel: undefined}, {kernel: ''}, {kernel: 'First\nSecond'},
        {sourceSha256: undefined}, {sourceSha256: 'invalid'},
        {passIndex: 0}, {keywords: ['SAVED_VARIANT']}
    ]) {
        await assert.rejects(requestUnityLive(absent, {...args, ...invalid}),
            /Invalid Unity bridge (?:Compute )?request/i, JSON.stringify(invalid));
        await assert.rejects(stat(absent), {code: 'ENOENT'});
    }
});
