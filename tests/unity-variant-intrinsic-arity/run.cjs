const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-return-type/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const shader = readFileSync(join(__dirname, 'IntrinsicArity.shader'), 'utf8');
const compute = readFileSync(join(__dirname, 'IntrinsicArity.compute'), 'utf8');
const define = '#define ADA_ARITY_PROFILE 0';
if (!shader.includes(define) || !compute.includes(define))
    throw new Error('Missing intrinsic arity profile anchor.');

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-return-type-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    copyFileSync(join(__dirname, 'IntrinsicArityShared.hlsl'), join(assets, 'IntrinsicArityShared.hlsl'));
    writeFileSync(join(assets, 'IntrinsicArity.shader'), shader);
    writeFileSync(join(assets, 'IntrinsicArity.compute'), compute);
    writeFileSync(join(assets, 'IntrinsicArityBadLerp.shader'),
        shader.replace('/IntrinsicArity"', '/IntrinsicArityBadLerp"').replace(define, '#define ADA_ARITY_PROFILE 1'));
    writeFileSync(join(assets, 'IntrinsicArityBadClamp.compute'), compute.replace(define, '#define ADA_ARITY_PROFILE 2'));
    copyFileSync(join(__dirname, 'IntrinsicAritySmoke.cs'), join(assets, 'Editor', 'IntrinsicAritySmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'IntrinsicAritySmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_VARIANT_INTRINSIC_ARITY_DEVICE ' + version + ' Metal',
        'UNITY_VARIANT_INTRINSIC_ARITY_SHADER IntrinsicArity RGBA=0,255,0,255',
        'UNITY_VARIANT_INTRINSIC_ARITY_COMPUTE MainKernel value=1',
        'UNITY_VARIANT_INTRINSIC_ARITY_PASS ' + version,
    ];
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
        console.log(marker);
    }
    for (const [profile, name] of [['Shader', 'lerp'], ['Compute', 'clamp']]) {
        const prefix = 'UNITY_VARIANT_INTRINSIC_ARITY_DIAGNOSTIC ' + profile + ' ' + name + ' ';
        const diagnostic = lines.find(line => line.startsWith(prefix));
        if (!diagnostic) throw new Error('Missing expected compiler diagnostic: ' + prefix);
        console.log(diagnostic);
    }
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
