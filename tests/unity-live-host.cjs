const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {mkdtempSync} = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');

async function runLiveHost(project, testFile, extensionRoot) {
    const code = process.env.VSCODE_EXECUTABLE || '/Applications/Visual Studio Code.app/Contents/MacOS/Code';
    const temp = mkdtempSync(path.join(process.platform === 'darwin' ? '/tmp' : tmpdir(), 'ada-live-'));
    console.log('VS Code profile:', temp);
    const env = {...process.env};
    delete env.ELECTRON_RUN_AS_NODE;
    const result = await new Promise((resolve, reject) => {
        const child = spawn(code, [
            '--user-data-dir=' + path.join(temp, 'profile'), '--extensions-dir=' + path.join(temp, 'extensions'),
            '--disable-updates', '--disable-extensions', '--disable-workspace-trust',
            '--extensionDevelopmentPath=' + extensionRoot,
            '--extensionTestsPath=' + path.resolve(__dirname, '..', 'test', 'host', testFile), project
        ], {env, stdio:'inherit', timeout:120000});
        child.once('error', reject);
        child.once('close', resolve);
    });
    assert.equal(result, 0, 'The isolated VS Code host test failed');
}

module.exports = {runLiveHost};
