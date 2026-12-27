const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {aliasHeader, cases, shaderSource} = require('./fixtures.cjs');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-alias-members/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-alias-members-matrix-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    writeFileSync(join(project, 'AliasMembersCases.json'), JSON.stringify({names: Object.keys(cases)}));
    for (const [name, directives] of Object.entries(cases)) {
        writeFileSync(join(assets, name + '.shader'), shaderSource(name, directives));
    }
    writeFileSync(join(assets, 'AliasTypes.hlsl'), aliasHeader);
    copyFileSync(join(__dirname, 'AliasMembersSmoke.cs'), join(assets, 'Editor', 'AliasMembersSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'AliasMembersSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));

    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_ALIAS_MEMBERS_DEVICE ' + version + ' Metal',
        'UNITY_ALIAS_MEMBERS_PASS ' + version,
    ];
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
    }
    const expectedRed = {
        AliasReceiver: 17, NestedAliasMembers: 13, ReturnedAliasMembers: 13,
        AliasVectorSwizzle: 4, NestedAliasVectorSwizzle: 4, AliasNumericPromotion: 6,
    };
    const expectedErrors = {
        UnknownAliasedField: "invalid subscript 'missingTone'",
        UnknownNestedAliasedField: "invalid subscript 'missingTone'",
        AliasVectorOutOfRange: "invalid subscript 'z'",
        NestedAliasVectorOutOfRange: "invalid subscript 'z'",
        AliasVectorMixedSwizzle: "invalid subscript 'xg'",
        AliasVectorRepeatedWrite: 'l-value specifies const object',
        AliasVectorWideInit: "cannot implicitly convert from 'typedef typedef typedef float2' to 'float4'",
    };
    for (const [name, fixture] of Object.entries(cases)) {
        const prefix = 'UNITY_ALIAS_MEMBERS_CASE ' + name + ' ';
        const results = lines.filter(line => line.startsWith(prefix));
        if (results.length !== 1)
            throw new Error('Missing or ambiguous result for ' + name);
        if (Object.hasOwn(expectedRed, name)) {
            if (!results[0].endsWith(' error=False pixel=' + expectedRed[name] + ',255,0,255'))
                throw new Error('Unexpected alias member pixel: ' + results[0]);
        } else {
            const probeLine = shaderSource(name, fixture).split('\n').findIndex(line => line.endsWith('// PROBE')) + 1;
            const diagnostic = 'UNITY_ALIAS_MEMBERS_COMPILER ' + name + ' Error Metal Assets/' + name + '.shader:' + probeLine + ' ';
            if (!results[0].endsWith(' error=True') ||
                !lines.some(line => line.startsWith(diagnostic) && line.endsWith(expectedErrors[name])))
                throw new Error('Unexpected alias member diagnostic: ' + results[0]);
        }
    }
    for (const line of lines.filter(line => line.startsWith('UNITY_ALIAS_MEMBERS_'))) console.log(line);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
