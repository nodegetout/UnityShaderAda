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

test('a material preview refreshes only for its saved material in the same Unity project', () => {
    const root = '/Volumes/Studio/Game';
    const preview = {projectRoot: root, shaderPath: root + '/Assets/Main.shader',
        materialPath: root + '/Assets/Materials/Selected [Preview].mat'};
    const change = (filePath, projectRoot = root) => shouldRefreshLivePreview(preview, {filePath, projectRoot}, 'darwin');
    assert.equal(change(preview.materialPath), true);
    assert.equal(change(root + '/Assets/Materials/../Materials/Selected [Preview].mat'), true);
    assert.equal(change(preview.materialPath, root + '/Assets/Materials'), false);
    assert.equal(change(preview.materialPath, '/Volumes/Studio/OtherGame'), false);
    assert.equal(change(root + '/Assets/Materials/Other.mat'), false);
    assert.equal(change(root + '/Assets/Fx/Selected [Preview].mat'), false);
    assert.equal(change(preview.materialPath + '.meta'), false);
    assert.equal(shouldRefreshLivePreview(preview, {filePath: preview.materialPath}, 'darwin'), false);
    assert.equal(change(root + '/Assets/Updated.hlsl'), true);
    assert.equal(change(preview.shaderPath), true);

    const windows = {projectRoot: 'D:/Projects/Game', shaderPath: 'D:/Projects/Game/Assets/Main.shader',
        materialPath: 'D:/Projects/Game/Assets/Fx/Selected.MAT'};
    assert.equal(shouldRefreshLivePreview(windows, {filePath: 'd:/projects/game/assets/fx/selected.mat',
        projectRoot: 'd:/projects/game'}, 'win32'), true);
});
