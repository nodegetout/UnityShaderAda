const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const {copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {basename, extname, join, resolve} = require('node:path');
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
    // Force the MSBuild graph to use materialized metadata copies outside its
    // bin directory, as Unity may do after a build-cache hit.
    function materializeCachedReferences() {
        const data = join(root, 'Library', 'MSBuild', 'ProjectData');
        const graphs = readdirSync(data).filter(name => /^(Editor|Player)(Debug|Release)\.json$/.test(name));
        const cache = join(temp, 'cached-assembly-references');
        for (const graph of graphs) {
            const file = join(data, graph);
            const input = JSON.parse(readFileSync(file, 'utf8'));
            const projects = new Map(input.projects.map(project => [project.name, project]));
            for (const project of input.projects) {
                project.referencePaths = project.referencePaths.map(reference => {
                    const name = basename(reference, extname(reference));
                    const target = project.referencedAssemblyNames.includes(name) && projects.get(name);
                    if (!target) return reference;
                    const directory = join(cache, graph);
                    mkdirSync(directory, {recursive: true});
                    const copy = join(directory, name + '.dll');
                    copyFileSync(target.outputPath, copy);
                    return copy;
                });
            }
            writeFileSync(file, JSON.stringify(input));
        }
        assert.ok(graphs.length >= 2, 'Expected Editor and Player MSBuild inputs');
        console.log('UNITY_SHADER_FIND_CACHED_MSBUILD_REFERENCES');
    }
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
        if (/^7000\./.test(version)) materializeCachedReferences();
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
