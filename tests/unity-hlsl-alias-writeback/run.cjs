const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {aliasHeader, cases, shaderSource} = require('./fixtures.cjs');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-alias-writeback/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const hostExport = process.env.ADA_HLSL_ALIAS_WRITEBACK_FIXTURE;
const selected = hostExport ? resolve(hostExport) : undefined;
const sharedAssets = ['AliasWriteback.shader', 'AliasWriteback.compute', 'AliasWriteback.hlsl'].map(file => {
    const baseline = readFileSync(join(__dirname, 'Assets', file));
    if (!selected) return [file, baseline];
    const source = baseline.toString('utf8');
    const expected = file.endsWith('.hlsl')
        ? source.replace('float Shade(Links::CrossAlias vectorTone)', 'float RenamedShade(Links::CrossAlias vectorTone)')
        : source.replace('Scope::Shade(localTone)', 'Scope::RenamedShade(localTone)');
    const actual = readFileSync(join(selected, file));
    if (!actual.equals(Buffer.from(expected)))
        throw new Error('Unexpected VS Code rename bytes in ' + file);
    return [file, actual];
});
if (selected) console.log('Verified VS Code alias overload rename: ' + selected);

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-alias-writeback-matrix-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    writeFileSync(join(project, 'AliasWritebackCases.json'), JSON.stringify({names: Object.keys(cases)}));
    for (const [name, directives] of Object.entries(cases)) {
        writeFileSync(join(assets, name + '.shader'), shaderSource(name, directives));
    }
    writeFileSync(join(assets, 'Aliases.hlsl'), aliasHeader);
    for (const [name, bytes] of sharedAssets) writeFileSync(join(assets, name), bytes);
    for (const file of ['AliasWritebackSmoke.cs', 'SharedAliasWritebackSmoke.cs'])
        copyFileSync(join(__dirname, file), join(assets, 'Editor', file));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'AliasWritebackSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));

    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_ALIAS_WRITEBACK_DEVICE ' + version + ' Metal',
        'UNITY_ALIAS_WRITEBACK_SHADER AliasSelection RGBA=17,29,17,32',
        'UNITY_ALIAS_WRITEBACK_COMPUTE ObserveAliasWriteback values=17,29,17,32',
        'UNITY_ALIAS_WRITEBACK_PASS ' + version,
    ];
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
    }
    const expectedRed = {
        AliasLocal: 17, AliasFormal: 17, AliasConstructor: 17, AliasCast: 17, AliasMatExact: 17,
        AliasStructExact: 17, AliasShadow: 29, OutFloatToUint: 17, OutUintToFloat: 29, OutIntToUint: 17,
        InoutFloatToUint: 19, InoutUintToFloat: 31, OutVectorNumeric: 29, InoutVectorNumeric: 31,
        ExactInVsConvertedOut: 29, ConvertedOutVsConvertedIn: 29, ConvertedOutVsConvertedInReversed: 17,
        NominalImplicitArgument: 29, NominalImplicitAssign: 29, ArrayAliasToPlainParameter: 29,
        PlainArrayToAliasParameter: 29, ArrayExtentCompetition: 17,
        TwoConvertedOut: 29, TwoConvertedOutReordered: 29, TwoConvertedInout: 29, TwoConvertedInoutReordered: 29,
    };
    const expectedErrors = {
        AliasDuplicateVector: 'ambiguous function call',
        AliasDuplicateMatrix: 'ambiguous function call',
        AliasDuplicateStruct: 'ambiguous function call',
        CrossedDirections: 'ambiguous function call',
        NominalExactBuilt: 'ambiguous function call',
        NominalExactAlt: 'ambiguous function call',
        ArrayAliasDuplicate: 'ambiguous function call',
        OutputOnlyConst: 'out parameters require l-value arguments',
        OutputOnlyTemporary: 'l-value specifies const object',
        InoutOutputShape: "cannot implicitly convert output parameter from 'float2' to 'uint4'",
    };
    for (const name of Object.keys(cases)) {
        const prefix = 'UNITY_ALIAS_WRITEBACK_CASE ' + name + ' ';
        const results = lines.filter(line => line.startsWith(prefix));
        if (results.length !== 1)
            throw new Error('Missing or ambiguous result for ' + name);
        if (Object.hasOwn(expectedRed, name)) {
            if (!results[0].endsWith(' error=False pixel=' + expectedRed[name] + ',255,0,255'))
                throw new Error('Unexpected alias or writeback pixel: ' + results[0]);
        } else {
            const diagnostic = 'UNITY_ALIAS_WRITEBACK_COMPILER ' + name + ' Error Metal ';
            if (!results[0].endsWith(' error=True') ||
                !lines.some(line => line.startsWith(diagnostic) && line.endsWith(expectedErrors[name])))
                throw new Error('Unexpected alias or writeback error: ' + results[0]);
        }
    }
    for (const line of lines.filter(line => line.startsWith('UNITY_ALIAS_WRITEBACK_'))) console.log(line);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
