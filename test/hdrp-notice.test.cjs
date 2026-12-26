const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { createHdrpDeprecationNotifier } = require('../out/hdrpNotice');

test('warns once per Unity 7 project configured with HDRP in Graphics or Quality', async t => {
    const fixtures = await fs.mkdtemp(path.join(os.tmpdir(), 'unity-hdrp-notice-'));
    t.after(() => fs.rm(fixtures, { recursive: true, force: true }));
    const projectWithQuality = path.join(fixtures, 'Quality');
    const projectWithGraphics = path.join(fixtures, 'Graphics');
    const hdrpAsset = '1'.repeat(32);
    const urpAsset = '2'.repeat(32);
    const hdrpScript = 'a'.repeat(32);
    const urpScript = 'b'.repeat(32);
    const reference = guid => '{fileID: 11400000, guid: ' + guid + ', type: 2}';

    async function write(root, relative, text) {
        const file = path.join(root, relative);
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, text + '\n');
    }

    async function setup(root, graphicsAsset) {
        await Promise.all([
            write(root, 'Packages/com.unity.render-pipelines.high-definition/Runtime/RenderPipeline/HDRenderPipelineAsset.cs.meta', 'guid: ' + hdrpScript),
            write(root, 'Packages/com.unity.render-pipelines.universal/Runtime/Data/UniversalRenderPipelineAsset.cs.meta', 'guid: ' + urpScript),
            write(root, 'Assets/Quality.asset.meta', 'guid: ' + hdrpAsset),
            write(root, 'Assets/Quality.asset', 'MonoBehaviour:\n  m_Script: ' + reference(hdrpScript)),
            write(root, 'Assets/Graphics.asset.meta', 'guid: ' + urpAsset),
            write(root, 'Assets/Graphics.asset', 'MonoBehaviour:\n  m_Script: ' + reference(urpScript)),
            write(root, 'ProjectSettings/GraphicsSettings.asset', 'GraphicsSettings:\n  m_CustomRenderPipeline: ' + reference(graphicsAsset))
        ]);
    }

    const notices = [];
    const notify = createHdrpDeprecationNotifier(projectRoot => notices.push(projectRoot));
    await setup(projectWithQuality, urpAsset);
    await notify(projectWithQuality, '7000.0.0b2');
    assert.deepEqual(notices, [], 'installing HDRP in a URP project does not trigger the notice');
    await write(projectWithQuality, 'ProjectSettings/QualitySettings.asset',
        'QualitySettings:\n  m_QualitySettings:\n  - name: High\n    customRenderPipeline: ' + reference(hdrpAsset));
    await notify(projectWithQuality, '6000.7.1f1');
    assert.deepEqual(notices, [], 'Unity 6 does not trigger the notice');
    await Promise.all([
        notify(projectWithQuality, '7000.0.0b2'),
        notify(projectWithQuality, '7000.0.0b2')
    ]);
    await notify(projectWithQuality, '7000.0.0b2');

    await setup(projectWithGraphics, hdrpAsset);
    await notify(projectWithGraphics, '7000.0.0b2');
    assert.deepEqual(notices, await Promise.all([projectWithQuality, projectWithGraphics].map(root => fs.realpath(root))));
});
