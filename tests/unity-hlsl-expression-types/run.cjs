const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {cases, shaderSource} = require('./fixtures.cjs');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-expression-types/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-expression-types-matrix-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    writeFileSync(join(project, 'ExpressionTypeCases.json'), JSON.stringify({names: Object.keys(cases)}));
    for (const [name, directives] of Object.entries(cases)) {
        writeFileSync(join(assets, name + '.shader'), shaderSource(name, directives));
    }
    copyFileSync(join(__dirname, 'ExpressionTypesSmoke.cs'), join(assets, 'Editor', 'ExpressionTypesSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'ExpressionTypesSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));

    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = ['UNITY_EXPRESSION_TYPES_DEVICE ' + version + ' Metal', 'UNITY_EXPRESSION_TYPES_PASS ' + version];
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
    }
    const expectedErrors = new Map([
        ['VectorGrowInit', "cannot implicitly convert from 'float2' to 'float4'"],
        ['VectorGrowAssign', "cannot implicitly convert from 'float2' to 'float4'"],
        ['MatrixCrossedShapeAdd', 'type mismatch'],
        ['IfVector', 'if statement conditional expressions must evaluate to a scalar'],
        ['IfMatrix', 'if statement conditional expressions must evaluate to a scalar'],
        ['WhileVector', 'scalar value expected'],
        ['WhileMatrix', 'scalar value expected'],
    ]);
    for (const name of Object.keys(cases)) {
        const prefix = 'UNITY_EXPRESSION_TYPES_CASE ' + name + ' ';
        const results = lines.filter(line => line.startsWith(prefix));
        if (results.length !== 1)
            throw new Error('Missing or ambiguous result for ' + name + ': ' + results.join('; '));
        const expectedError = expectedErrors.get(name);
        if (expectedError === undefined) {
            if (!results[0].endsWith(' error=False pixel=0,255,0,255'))
                throw new Error('Expected green pixel: ' + results[0]);
        } else {
            const diagnostic = 'UNITY_EXPRESSION_TYPES_COMPILER ' + name + ' Error Metal Assets/' + name + '.shader:12 ';
            if (!results[0].endsWith(' error=True') || !lines.includes(diagnostic + expectedError))
                throw new Error('Expected Metal compiler error for ' + name + ': ' + expectedError);
        }
    }
    for (const line of lines.filter(line => line.startsWith('UNITY_EXPRESSION_TYPES_'))) console.log(line);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
