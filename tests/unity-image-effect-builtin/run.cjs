const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, exportedShader, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') || !exportedShader ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-image-effect-builtin/run.cjs /path/to/Unity VERSION /path/to/BuiltinImageEffect.shader [-noUpm]');
}

const source = resolve(exportedShader);
const original = readFileSync(source);
const temp = mkdtempSync(join(tmpdir(), 'ada-unity-image-effect-builtin-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');
console.log('VS Code Shader fixture:', source);

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    const fixture = join(assets, 'BuiltinImageEffect.shader');
    writeFileSync(fixture, original);
    copyFileSync(join(__dirname, 'ImageEffectSmoke.cs'), join(assets, 'Editor', 'ImageEffectSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'ImageEffectSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));

    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    for (const label of ['default-red', 'default-green', 'gray-red', 'gray-green']) {
        const prefix = 'UNITY_IMAGE_EFFECT_BUILTIN_PIXEL ' + label + ' RGBA=';
        const matches = lines.filter(line => line.startsWith(prefix));
        if (matches.length !== 1) throw new Error('Missing or ambiguous Unity pixel result: ' + label);
        console.log(matches[0]);
    }
    const pass = 'UNITY_IMAGE_EFFECT_BUILTIN_PASS ' + version;
    if (!lines.includes(pass)) throw new Error('Missing expected Unity result: ' + pass);
    if (!readFileSync(source).equals(original) || !readFileSync(fixture).equals(original))
        throw new Error('The exported or staged Shader changed during the Unity test.');
    console.log(pass);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
