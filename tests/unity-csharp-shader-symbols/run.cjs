const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const {cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const [executable, version, ...flags] = process.argv.slice(2);
    if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
        flags.some(flag => !['--host', '--keep', '-noUpm'].includes(flag))) {
        throw new Error('Usage: node tests/unity-csharp-shader-symbols/run.cjs /path/to/Unity version [--host] [--keep] [-noUpm]');
    }
    const temp = realpathSync(mkdtempSync(join(tmpdir(), 'ada-unity-shader-symbols-')));
    const root = join(temp, 'project');
    console.log('Unity Shader.Find fixture:', root);
    mkdirSync(join(root, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(root, 'Packages'));
    cpSync(join(__dirname, 'Assets'), join(root, 'Assets'), {recursive: true});
    writeFileSync(join(root, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(root, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    function checkInUnity(stage, symbolTarget, renameTarget) {
        const log = join(temp, 'Unity-' + stage + '.log');
        const args = ['-batchmode', '-projectPath', root, '-executeMethod', 'ShaderFindSymbolSmoke.Run', '-logFile', log];
        if (flags.includes('-noUpm')) args.push('-noUpm');
        const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 240000});
        if (child.error) throw child.error;
        assert.equal(child.status, 0, 'Unity failed. See ' + log);
        const lines = readFileSync(log, 'utf8').split(/\r?\n/);
        const markers = ['local', 'cross-file', 'cross-assembly', 'interpolation', 'constant-prefix',
            'defined-branch', 'qualified-shadow'].map(name =>
            'UNITY_SHADER_FIND_SYMBOL_CASE ' + name + ' ' + symbolTarget);
        for (const name of ['rename-concat', 'rename-static-import'])
            markers.push('UNITY_SHADER_FIND_SYMBOL_CASE ' + name + ' ' + renameTarget);
        markers.push('UNITY_SHADER_FIND_PLAYER_COMPILED', 'UNITY_SHADER_FIND_SYMBOL_PASS ' + version);
        for (const marker of markers) {
            assert.ok(lines.includes(marker), 'Missing ' + marker + ' in ' + log);
            console.log(marker);
        }
    }
    checkInUnity('initial', 'Hidden/UnityShaderAda/SymbolTarget', 'Hidden/UnityShaderAda/RenameTarget');
    if (flags.includes('--host')) {
        const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
        await runLiveHost(root, 'csharp-shader-symbols.cjs', extension);
        checkInUnity('renamed', 'Hidden/UnityShaderLab/ComputedTarget', 'Hidden/UnityShaderLab/RenamedTarget');
    }
    if (!flags.includes('--keep')) rmSync(temp, {recursive: true, force: true});
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
