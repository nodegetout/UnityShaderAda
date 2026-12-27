const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {expressionHeader, cases, shaderSource} = require('./fixtures.cjs');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-expression-members/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-expression-members-matrix-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    writeFileSync(join(project, 'ExpressionMembersCases.json'), JSON.stringify({names: Object.keys(cases)}));
    for (const [name, directives] of Object.entries(cases)) {
        writeFileSync(join(assets, name + '.shader'), shaderSource(name, directives));
    }
    writeFileSync(join(assets, 'ExpressionTypes.hlsl'), expressionHeader);
    copyFileSync(join(__dirname, 'ExpressionMembersSmoke.cs'), join(assets, 'Editor', 'ExpressionMembersSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'ExpressionMembersSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));

    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_EXPRESSION_MEMBERS_DEVICE ' + version + ' Metal',
        'UNITY_EXPRESSION_MEMBERS_PASS ' + version,
    ];
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
    }
    const expectedRed = {
        ArithmeticMember: 4, VectorArithmeticMember: 6, VectorMultiplyTruncation: 12, MatrixArithmeticRowMember: 6, MatrixBroadcastRowMember: 6,
        ScalarConditionalMember: 4, ScalarConditionalBroadcastMember: 7, VectorConditionalMember: 9, VectorConditionalScalarBranches: 7,
        MatrixConditionalRowMember: 9, ArrayIndexMember: 6, StructArrayIndexMember: 6,
        VectorIndexMember: 4, MatrixIndexMember: 6, FloatArrayIndex: 6, FloatVectorIndex: 4, FloatMatrixIndex: 6, NegativeFractionalArrayIndex: 4,
    };
    const scalarCondition = 'if statement conditional expressions must evaluate to a scalar';
    const indexableType = 'array, matrix, vector, or indexable object type expected in index expression';
    const indexType = 'invalid type for index - index must be a scalar, or a vector with the correct number of dimensions';
    const outOfBounds = 'array index out of bounds';
    const expectedErrors = {
        NegativeArithmeticSwizzle: "invalid subscript 'z'",
        NegativeMatrixRowSwizzle: "invalid subscript 'z'",
        CrossedMatrixArithmetic: 'type mismatch',
        InvalidVectorCondition: scalarCondition,
        InvalidMatrixCondition: scalarCondition,
        VectorConditionalWideBranches: 'dimension of conditional does not match value',
        VectorConditionalWideBranchZ: 'dimension of conditional does not match value',
        MismatchedVectorTernary: "cannot implicitly convert from 'float2' to 'const float3'",
        ScalarIndex: indexableType,
        ScalarOutOfBoundsIndex: indexableType,
        VectorArrayIndex: indexType,
        VectorVectorIndex: indexType,
        VectorMatrixIndex: indexType,
        OutOfBoundsArray: outOfBounds,
        OutOfBoundsVector: outOfBounds,
        OutOfBoundsMatrix: outOfBounds,
        NegativeArrayIndex: outOfBounds,
    };
    for (const [name, fixture] of Object.entries(cases)) {
        const prefix = 'UNITY_EXPRESSION_MEMBERS_CASE ' + name + ' ';
        const results = lines.filter(line => line.startsWith(prefix));
        if (results.length !== 1)
            throw new Error('Missing or ambiguous result for ' + name);
        if (Object.hasOwn(expectedRed, name)) {
            if (!results[0].endsWith(' error=False pixel=' + expectedRed[name] + ',255,0,255'))
                throw new Error('Unexpected expression member pixel: ' + results[0]);
        } else {
            const probeLine = shaderSource(name, fixture).split('\n').findIndex(line => line.endsWith('// PROBE')) + 1;
            const diagnostic = 'UNITY_EXPRESSION_MEMBERS_COMPILER ' + name + ' Error Metal Assets/' + name + '.shader:' + probeLine + ' ';
            if (!results[0].endsWith(' error=True') ||
                !lines.some(line => line.startsWith(diagnostic) && line.endsWith(expectedErrors[name])))
                throw new Error('Unexpected expression member diagnostic: ' + results[0]);
        }
    }
    for (const line of lines.filter(line => line.startsWith('UNITY_EXPRESSION_MEMBERS_'))) console.log(line);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
