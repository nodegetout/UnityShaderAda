const assert = require('node:assert/strict');
const {mkdir, mkdtemp, rm, writeFile} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {beeCompilations, mergeCsharpShaderConfigurations} = require('../out/csharpShaderProject');
const {encodeCsharpShaderName} = require('../out/csharpShaderNames');

const computed = {
    name: 'Example/Source',
    start: 50,
    end: 59,
    style: 'expression',
    expressionStart: 50,
    expressionEnd: 59,
};

function graph(uses, disabled = [], hash = 'shared', file = '/Project/Assets/Lookup.cs') {
    return {files: [{file, hash, uses, disabled}]};
}

test('merges identical Editor and Player occurrences and preserves disjoint conditional references', () => {
    const playerOnly = {...computed, start: 21, end: 33, expressionStart: 21, expressionEnd: 33};
    const result = mergeCsharpShaderConfigurations([
        graph([computed], [{start: 10, end: 40}]),
        graph([playerOnly, computed]),
        graph([], [{start: 10, end: 71}]),
        graph([], [], 'different', '/Project/Assets/Unrelated.cs'),
    ]);
    assert.deepEqual(result.files[0].uses,
        [{...playerOnly, renameBlocked: false}, {...computed, renameBlocked: false}]);
});

test('an active alternative binding, value, expression shape or generated use blocks the shared source span', () => {
    const alternatives = [
        [],
        [{...computed, name: 'Example/Other'}],
        [{...computed, end: 55, expressionEnd: 55}],
        [{...computed, style: 'regular'}],
        [{...computed, renameBlocked: true}],
    ];
    for (const uses of alternatives) {
        const result = mergeCsharpShaderConfigurations([graph([computed]), graph(uses)]);
        assert.equal(result.files[0].uses[0].renameBlocked, true);
    }
});

test('disagreeing source snapshots and failed compilation graphs invalidate the rename index', () => {
    const stale = mergeCsharpShaderConfigurations([graph([computed]), graph([computed], [], 'changed')]);
    assert.equal(stale.failed, true);
    assert.deepEqual(stale.files, []);
    const unavailable = mergeCsharpShaderConfigurations([graph([computed]), {files: [], failed: true}]);
    assert.equal(unavailable.failed, true);
});

test('regular C# replacement literals escape Unicode line separators', () => {
    assert.equal(encodeCsharpShaderName('Example/\u2028Name\u2029', 'regular'), 'Example/\\u2028Name\\u2029');
});

test('discovers the Editor and both generations of Bee Player configuration names', async t => {
    const root = await mkdtemp(path.join(tmpdir(), 'ada-bee-shader-config-'));
    t.after(() => rm(root, {recursive: true, force: true}));
    const bee = path.join(root, 'Library', 'Bee');
    await mkdir(bee, {recursive: true});
    const version = '2022.3.62f3';
    const names = ['200b0aEDbg', '200b0aPDevDbg', '200b0aP', 'f00dPDev', 'f00dPRel'];
    for (const name of [...names, '200b0aEDbgSkipCompile', 'ab12PDbg']) {
        const rsp = `Library/Bee/artifacts/${name}.dag/Example.rsp`;
        await writeFile(path.join(bee, name + '.dag.outputdata'), JSON.stringify({
            'ScriptCompilationBuildProgram.Data.ScriptCompilationData_Out': {Assemblies: [{ScriptUpdaterRsp: rsp}]}
        }));
        await writeFile(path.join(bee, name + '-inputdata.json'), JSON.stringify({
            'BeeBuildProgramCommon.Data.ConfigurationData': {UnityVersion: name === 'ab12PDbg' ? '6000.7.1f1' : version},
            'ScriptCompilationBuildProgram.Data.ScriptCompilationData': {BuildTarget: 'StandaloneOSX'}
        }));
    }

    const contexts = await beeCompilations(root, version);
    const graphNames = contexts.map(({responses: [rsp]}) => path.basename(path.dirname(rsp), '.dag'));
    assert.equal(graphNames[0], names[0]);
    assert.deepEqual(graphNames.sort(), names.sort());
});
