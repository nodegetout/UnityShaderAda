const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {cases, source} = require('./fixtures.cjs');

const metalBufferSize = 'Metal shading language does not support buffer size query from shader';
const badIndex = 'invalid type for index';
const noIndex = 'indexable object type expected';
const metalGatherCompare = 'Metal supports gather compare only for the first component';
const expectedErrors = {
    GatherCmpGreen: metalGatherCompare,
    GatherBadOffsetCount: "'GatherGreen': no matching",
    MsBadLocation: "'Load': no matching",
    MsBadStatus: 'l-value specifies const object',
    OneDArrayBadLocation: "'Sample': no matching",
    TypedByteLoad: "invalid subscript 'Load'",
    TypedByteLoadStruct: "invalid subscript 'Load'",
    TypedByteLoadStatus: "invalid subscript 'Load'",
    TypedRWByteStore: "invalid subscript 'Store'",
    TypedRWByteStoreDeduced: "'Store': no matching",
    TypedByteLoadStatusDxc: '(RW)ByteAddressBuffer::Load(in address, out status) not supported',
    CmpSampler: "'SampleCmp': no matching 3 parameter intrinsic method",
    CmpSwizzle: "invalid subscript 'y'",
    GatherBadWidth: "'Gather': no matching 2 parameter intrinsic method",
    DimsArity: "'GetDimensions': no matching 3 parameter intrinsic method",
    DimsVector: "'GetDimensions': no matching 2 parameter intrinsic method",
    DimsExpr: "'GetDimensions': no matching 2 parameter intrinsic method",
    DimsReadOnly: "'GetDimensions': no matching 2 parameter intrinsic method",
    DimsVoid: "invalid subscript 'x'",
    CubeGatherOffset: "'Gather': no matching 3 parameter intrinsic method",
    CubeLoad: "does not have method 'Load'",
    CubeIndex: noIndex,
    VolumeCmp: "does not have method 'SampleCmp'",
    VolumeGather: "does not have method 'Gather'",
    Read2DIndexScalar: badIndex,
    Read2DIndexWide: badIndex,
    Read2DIndexNarrow: badIndex,
    Write2DWidth: badIndex,
    Write2DScalar: badIndex,
    Write2DSample: "does not have method 'SampleLevel'",
    BufferBadIndex: badIndex,
    BufferSingleLaneIndex: badIndex,
    BufferDims: metalBufferSize,
    RWBufferDims: metalBufferSize,
    StructuredDims: metalBufferSize,
    RWStructuredDims: metalBufferSize,
    ByteStatusVector: "'Load2': no matching 2 parameter intrinsic method",
    ByteIndex: noIndex,
    ByteDims: metalBufferSize,
    RWByteDims: metalBufferSize,
    RWByteStoreWidth: "'Store4': no matching 2 parameter intrinsic method",
    AppendBad: "'Append': cannot convert",
    AppendDims: metalBufferSize,
    ConsumeDims: metalBufferSize
};

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-resource-api/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-resource-api-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    const shaders = [];
    const computes = [];
    for (const [name, item] of Object.entries(cases)) {
        (item.compute ? computes : shaders).push(name);
        writeFileSync(join(assets, name + (item.compute ? '.compute' : '.shader')), source(name, item));
    }
    writeFileSync(join(project, 'ResourceApiCases.json'), JSON.stringify({shaders, computes}));
    copyFileSync(join(__dirname, 'ResourceApiSmoke.cs'), join(assets, 'Editor', 'ResourceApiSmoke.cs'));
    const child = spawnSync(resolve(executable), [
        '-batchmode', '-projectPath', project, '-executeMethod', 'ResourceApiSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ], {stdio: 'inherit', timeout: 180000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/).filter(line => line.startsWith('UNITY_RESOURCE_API_'));
    console.log(lines.join('\n'));
    if (!lines.includes('UNITY_RESOURCE_API_PASS ' + version + ' Metal')) throw new Error('Missing Unity pass marker.');
    for (const [name, item] of Object.entries(cases)) {
        const typedBufferDimensions = name === 'BufferDims' || name === 'RWBufferDims';
        const diagnostic = typedBufferDimensions && version === '7000.0.0b2' ? undefined : expectedErrors[name];
        const prefix = 'UNITY_RESOURCE_API_CASE ' + name + ' ';
        const results = lines.filter(line => line.startsWith(prefix));
        if (results.length !== 1 || results[0] !== prefix + (diagnostic ? 'error' : 'compiled'))
            throw new Error('Unexpected Unity result for ' + name + ': ' + results.join(', '));
        if (!diagnostic && name !== 'Write2DWideLoad') continue;
        const lineNumber = source(name, item).split('\n').findIndex(line => line.endsWith('// PROBE')) + 1;
        const file = name + (item.compute ? '.compute' : '.shader') + ':' + lineNumber + ' ';
        const severity = diagnostic ? 'Error' : 'Warning';
        const compiler = 'UNITY_RESOURCE_API_COMPILER ' + name + ' ' + severity + ' Metal ';
        const locations = diagnostic === metalBufferSize ? [':0 '] : diagnostic === metalGatherCompare ?
            ['Assets/' + name + '.shader:0 ', name + '.shader:0 '] : ['Assets/' + file, file];
        if (!lines.some(line => locations.some(location => line.startsWith(compiler + location)) &&
            line.includes(diagnostic ?? 'implicit truncation of vector type')))
            throw new Error('Missing expected Unity ' + severity.toLowerCase() + ' for ' + name);
    }
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
