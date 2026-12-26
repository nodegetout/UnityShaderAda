const {test} = require('node:test');
const assert = require('node:assert/strict');
const {shouldRefreshLivePreview} = require('../out/livePreviewRefresh');

test('refreshes the saved preview shader and includes owned by the same Unity project only', () => {
    const root = '/Volumes/Studio/Game';
    const preview = {projectRoot: root, shaderPath: root + '/Assets/Fx/Main.shader'};
    const posix = (filePath, projectRoot) =>
        shouldRefreshLivePreview(preview, {filePath, projectRoot}, 'darwin');
    assert.equal(posix(root + '/Assets/Fx/../Fx/Main.shader'), true);
    assert.equal(posix(preview.shaderPath, root + '/'), true);
    assert.equal(posix(preview.shaderPath, root + '/Nested'), false);
    assert.equal(posix(root + '/Assets/Fx/Other.shader', root), false);
    assert.equal(posix(root + '/Assets/Fx/MAIN.shader', root), false);
    for (const ext of ['cginc', 'hlsl', 'hlsli', 'hlslinc', 'HLSL']) {
        assert.equal(posix(root + '/Packages/com.example.effects/测试.' + ext, root), true);
    }
    for (const file of ['Material.mat', 'Kernel.compute', 'Settings.json', 'Shared.hlsl.meta']) {
        assert.equal(posix(root + '/Assets/' + file, root), false);
    }
    assert.equal(posix(root + '/Assets/Common.hlsl'), false);
    assert.equal(posix(root + '/Assets/Nested/Common.hlsl', root + '/Assets/Nested'), false);
    assert.equal(posix('/Volumes/Studio/Game2/Assets/Fx/Common.hlsl', root), false);
    assert.equal(posix(root + '/Assets/../../Outside.hlsl', root), false);
    assert.equal(posix('Assets/Fx/Main.shader', root), false);
    assert.equal(posix(root + '/Assets/Part\0.hlsl', root), false);

    const windowsPreview = {
        projectRoot: 'D:\\Projects\\Game',
        shaderPath: 'D:\\Projects\\Game\\Assets\\Main.shader',
    };
    const windows = (filePath, projectRoot) =>
        shouldRefreshLivePreview(windowsPreview, {filePath, projectRoot}, 'win32');
    assert.equal(windows('d:/PROJECTS/game/Assets/main.shader'), true);
    assert.equal(windows('D:/Projects/Game/Assets/Common.HLSLI', 'd:\\projects\\game\\'), true);
    assert.equal(windows('E:/Projects/Game/Assets/Common.hlsl', 'D:/Projects/Game'), false);
    assert.equal(windows('\\Projects\\Game\\Assets\\Common.hlsl', 'D:/Projects/Game'), false);
    assert.equal(shouldRefreshLivePreview({
        projectRoot: '\\\\build\\Share\\Game', shaderPath: '\\\\build\\Share\\Game\\Assets\\Main.shader',
    }, {filePath: '//BUILD/share/Game/Assets/Common.hlsl', projectRoot: '//build/share/game'}, 'win32'), true);
});
