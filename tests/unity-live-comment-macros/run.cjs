const {spawnSync} = require('node:child_process');
const {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-live-comment-macros/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const hostExport = process.env.ADA_LIVE_COMMENT_MACROS_FIXTURE;
const selected = hostExport ? resolve(hostExport) : undefined;
const fixtures = ['LiveCommentMacros.shader', 'LiveCommentMacros.compute', 'LiveCommentMacros.hlsl'].map(file => {
    const baseline = readFileSync(join(__dirname, 'Assets', file));
    if (!selected) return [file, baseline];
    const actual = readFileSync(join(selected, file));
    if (!actual.equals(baseline)) throw new Error('Unexpected VS Code source changes in ' + file);
    return [file, actual];
});
const editorScript = 'Editor/LiveCommentMacrosSmoke.cs';
fixtures.push([editorScript, readFileSync(join(__dirname, 'Assets', editorScript))]);
if (selected) console.log('Verified byte-identical VS Code fixture: ' + selected);

function injectEquivalentDefines(file, original) {
    const text = original.toString('utf8');
    if (file.endsWith('.hlsl')) {
        return text.replace('//! ADA_LEVEL:1\n', '//! ADA_LEVEL:1\n#ifndef ADA_LEVEL\n#define ADA_LEVEL 1\n#endif\n');
    }
    return text.replace(/^([ \t]*)\/\/! ADA_LIVE;ADA_LEVEL:2$/m,
        '$&\n$1#define ADA_LIVE 1\n$1#define ADA_LEVEL 2')
        .replace(/^([ \t]*)\/\/! ADA_LEVEL:1$/m, '$&\n$1#define ADA_LEVEL 1');
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-live-comment-macros-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    const injected = join(project, 'Injected');
    mkdirSync(injected);
    for (const [file, bytes] of fixtures) {
        writeFileSync(join(assets, file), bytes);
        if (file.startsWith('Editor/')) continue;
        const equivalent = injectEquivalentDefines(file, bytes);
        if (equivalent === bytes.toString('utf8'))
            throw new Error('Missing macro comment in ' + file);
        writeFileSync(join(injected, file), equivalent);
    }

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'LiveCommentMacrosSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_LIVE_COMMENT_MACROS_DEVICE ' + version + ' Metal',
        'UNITY_LIVE_COMMENT_MACROS_SHADER original LiveA RGBA=7,255,0,255',
        'UNITY_LIVE_COMMENT_MACROS_SHADER original LiveB RGBA=11,255,0,255',
        'UNITY_LIVE_COMMENT_MACROS_COMPUTE original LiveKernelA value=37',
        'UNITY_LIVE_COMMENT_MACROS_COMPUTE original LiveKernelB value=47',
        'UNITY_LIVE_COMMENT_MACROS_SHADER injected LiveA RGBA=23,255,0,255',
        'UNITY_LIVE_COMMENT_MACROS_SHADER injected LiveB RGBA=17,255,0,255',
        'UNITY_LIVE_COMMENT_MACROS_COMPUTE injected LiveKernelA value=53',
        'UNITY_LIVE_COMMENT_MACROS_COMPUTE injected LiveKernelB value=63',
        'UNITY_LIVE_COMMENT_MACROS_PASS ' + version,
    ];
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
        console.log(marker);
    }
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
