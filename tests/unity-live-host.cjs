const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {existsSync, mkdtempSync, readFileSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');

async function runLiveHost(project, testFile, extensionRoot, options = {}) {
    const app = '/Applications/Visual Studio Code.app';
    const env = {...(options.env ?? process.env)};
    const code = env.VSCODE_EXECUTABLE || path.join(app, 'Contents/MacOS/Code');
    const launchServices = process.platform === 'darwin' && !env.VSCODE_EXECUTABLE;
    const temp = options.temp ?? mkdtempSync(path.join(process.platform === 'darwin' ? '/tmp' : tmpdir(), 'ada-live-'));
    console.log('VS Code profile:', temp);
    delete env.ELECTRON_RUN_AS_NODE;
    const original = path.resolve(__dirname, '..', 'test', 'host', testFile);
    const output = path.join(temp, 'host-stdout.log');
    const errors = path.join(temp, 'host-stderr.log');
    const completed = path.join(temp, 'host-passed');
    const bootstrap = path.join(temp, 'host-entry.cjs');
    if (launchServices) {
        // open waits for the GUI instance, but its exit code does not carry the test outcome.
        writeFileSync(bootstrap, `exports.run = async () => {
            await require(${JSON.stringify(original)}).run();
            require('node:fs').writeFileSync(${JSON.stringify(completed)}, 'passed');
        };\n`);
    }
    const arguments_ = [
        '--user-data-dir=' + path.join(temp, 'profile'), '--extensions-dir=' + path.join(temp, 'extensions'),
        '--disable-updates', ...(options.disableExtensions === false ? [] : ['--disable-extensions']), '--disable-workspace-trust',
        '--extensionDevelopmentPath=' + extensionRoot,
        '--extensionTestsPath=' + (launchServices ? bootstrap : original), project
    ];
    const settings = Object.entries(env).filter(([name]) => /^(?:ADA_|UNITY_)/.test(name));
    const gui = ['-n', '-W', '-g', '-a', app, '--stdout', output, '--stderr', errors,
        ...settings.flatMap(([name, value]) => ['--env', name + '=' + value]), '--args', ...arguments_];
    const {status, signal} = await new Promise((resolve, reject) => {
        const child = spawn(launchServices ? '/usr/bin/open' : code, launchServices ? gui : arguments_,
            {env, stdio: 'inherit', timeout: 120000});
        child.once('error', reject);
        child.once('close', (status, signal) => resolve({status, signal}));
    });
    if (launchServices) {
        if (existsSync(output)) process.stdout.write(readFileSync(output));
        if (existsSync(errors)) process.stderr.write(readFileSync(errors));
    }
    assert.equal(status, 0, 'The isolated VS Code host exited with ' + (signal ?? status));
    if (launchServices) assert.ok(existsSync(completed), 'The isolated VS Code host did not complete the test');
}

module.exports = {runLiveHost};
