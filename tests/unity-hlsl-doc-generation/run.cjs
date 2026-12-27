const {spawnSync} = require('node:child_process');
const {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-doc-generation/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const fixtures = ['GeneratedDocs.shader', 'GeneratedDocs.hlsl', 'Editor/HlslDocGenerationSmoke.cs'].map(file =>
    [file, readFileSync(join(__dirname, 'Assets', file))]);
const hostExport = process.env.ADA_HLSL_DOC_FIXTURE;
if (hostExport) {
    const selected = resolve(hostExport);
    for (const asset of fixtures) {
        const [file, original] = asset;
        if (file.startsWith('Editor/')) continue;
        const expected = file === 'GeneratedDocs.hlsl' ? expectedHeader(original) : original;
        const actual = readFileSync(join(selected, file));
        if (!actual.equals(expected)) throw new Error('Unexpected generated documentation bytes in ' + file);
        asset[1] = actual;
    }
    console.log('VS Code documentation fixture: ' + selected);
}

function expectedHeader(original) {
    return Buffer.from(original.toString('utf8')
        .replace('//\nfloat GeneratedTone', [
            '/// <summary>',
            '/// ',
            '/// </summary>',
            '/// <param name="intensity"></param>',
            '/// <param name="bias"></param>',
            '/// <returns></returns>',
            'float GeneratedTone',
        ].join('\n'))
        .replace('    //\n    float weight;', '    /**\n     * @brief \n     */\n    float weight;')
        .replace('//\nstatic const float GeneratedGain',
            '/// <summary>\n/// \n/// </summary>\nstatic const float GeneratedGain')
        .replace('return intensity; } //', 'return intensity; } ///'));
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-doc-generation-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    for (const [file, bytes] of fixtures) writeFileSync(join(assets, file), bytes);

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'HlslDocGenerationSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_HLSL_DOC_GENERATION_PIXEL 64,255,0,255',
        'UNITY_HLSL_DOC_GENERATION_PASS ' + version + ' Metal',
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
