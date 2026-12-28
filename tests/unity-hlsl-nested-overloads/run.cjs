const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {files, negativeFiles, expectedAmbiguities, macroFiles} = require('./fixtures.cjs');

const macros = process.env.ADA_HLSL_MACRO_ARGUMENTS === '1';
const [executable, version, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-nested-overloads/run.cjs /path/to/Unity editorVersion');
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-nested-overloads-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');
const marker = 'UNITY_NESTED_OVERLOADS_';

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), `m_EditorVersion: ${version}\n`);
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    for (const [file, source] of Object.entries({...macros ? macroFiles : files, ...negativeFiles})) {
        writeFileSync(join(assets, file), source);
    }
    const smoke = 'NestedOverloadsSmoke.cs';
    copyFileSync(join(__dirname, smoke), join(assets, 'Editor', smoke));

    const args = [
        '-batchmode', '-force-metal', '-noUpm', '-projectPath', project,
        '-executeMethod', 'NestedOverloadsSmoke.Run', '-quit', '-logFile', log,
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));

    const results = readFileSync(log, 'utf8').split(/\r?\n/).filter(line => line.startsWith(marker));
    for (const line of results) console.log(line);
    for (const result of [`DEVICE ${version} Metal`, 'SHADER 13,30,64,255', 'COMPUTE 13,30,64']) {
        if (!results.includes(marker + result)) throw new Error('Missing expected Unity result: ' + result);
    }
    for (const [name, {functionName, line}] of Object.entries(expectedAmbiguities)) {
        const prefix = `${marker}COMPILER Assets/${name} Error Metal `;
        const diagnostic = `'Nested::${functionName}': ambiguous function call`;
        const computeSuffix = name.endsWith('.compute') ? ' at kernel ObserveNested' : '';
        const expected = [name, `Assets/${name}`].map(file =>
            `${prefix}${file}:${line} ${diagnostic}${computeSuffix}`);
        if (!expected.some(result => results.includes(result))) {
            throw new Error('Missing expected Unity compiler ambiguity: ' + name + ' ' + diagnostic);
        }
    }
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
