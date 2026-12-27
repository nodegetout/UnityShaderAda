const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-variant-syntax-diagnostics/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const valid = readFileSync(join(__dirname, 'BranchSyntax.shader'), 'utf8');
const defineAnchor = '// NATIVE_BRANCH_SYNTAX_DEFINE';
const shaderName = '"Hidden/UnityShaderAda/BranchSyntax"';
if (!valid.includes(defineAnchor) || !valid.includes(shaderName))
    throw new Error('Missing expected malformed-profile injection anchors.');
const malformed = valid.replace(defineAnchor, '#define ADA_BAD_SYNTAX 1')
    .replace(shaderName, '"Hidden/UnityShaderAda/BranchSyntaxMalformed"');

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-variant-syntax-diagnostics-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    writeFileSync(join(assets, 'BranchSyntax.shader'), valid);
    writeFileSync(join(assets, 'BranchSyntaxMalformed.shader'), malformed);
    copyFileSync(join(__dirname, 'BranchSyntaxSmoke.cs'), join(assets, 'Editor', 'BranchSyntaxSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'BranchSyntaxSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_BRANCH_SYNTAX_DEVICE ' + version + ' Metal',
        'UNITY_BRANCH_SYNTAX_SHADER BranchSyntax RGBA=0,255,0,255',
        'UNITY_BRANCH_SYNTAX_PASS ' + version,
    ];
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
        console.log(marker);
    }
    const rejected = lines.filter(line => line.startsWith('UNITY_BRANCH_SYNTAX_REJECT BranchSyntaxMalformed.shader:'));
    if (rejected.length !== 1) throw new Error('Missing malformed branch compiler diagnostic.');
    console.log(rejected[0]);
    const diagnostic = lines.find(line => line.startsWith('UNITY_BRANCH_SYNTAX_DIAGNOSTIC '));
    if (!diagnostic) throw new Error('Missing active-branch compiler message.');
    console.log(diagnostic);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
