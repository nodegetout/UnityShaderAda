const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {test} = require('node:test');
const {resolveCapturedShaderSources} = require('../out/renderDocLocalSources');

function trace(...sources) {
    return {eventId: 7, stage: 'vertex', steps: sources.map((source, step) => ({
        step, instruction: step, callstack: [], changes: [], source,
    })), complete: true, truncated: false, inputs: [], sourceMapping: true};
}

async function fixture(t) {
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'ada-source-model-'));
    t.after(() => fs.rm(temp, {recursive: true, force: true}));
    const root = await fs.realpath(temp);
    const project = async name => {
        const folder = path.join(root, name);
        await fs.mkdir(path.join(folder, 'Assets'), {recursive: true});
        await fs.mkdir(path.join(folder, 'Packages'));
        await fs.mkdir(path.join(folder, 'ProjectSettings'));
        await fs.writeFile(path.join(folder, 'ProjectSettings/ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
        return folder;
    };
    const read = [];
    const visited = [];
    const io = {
        async realpath(file) {
            visited.push(file);
            return fs.realpath(file);
        },
        async getText(file) {
            read.push(file);
            return fs.readFile(file, 'utf8');
        },
    };
    return {root, project, read, visited, io};
}

test('rebases captured paths into Assets and Packages and verifies physical source snippets', async t => {
    const env = await fixture(t);
    const unity = await env.project('One');
    await fs.mkdir(path.join(unity, 'Packages', 'com.example'));
    const asset = path.join(unity, 'Assets', 'Color.shader');
    const include = path.join(unity, 'Packages', 'com.example', 'Shared.hlsl');
    await fs.writeFile(asset, '// traced\r\n\tfloat4 frag() {\r\n    return 1;\n}\n');
    await fs.writeFile(include, 'half4 Render() {}\n');
    const assetCapture = String.raw`C:\BuildAgent\My Project\Assets\Color.shader`;
    const includeCapture = '/Volumes/Build/Packages/com.example/Shared.hlsl';
    const result = await resolveCapturedShaderSources(trace(
        {file: assetCapture, line: 2, text: ' float4 frag() {'},
        {file: assetCapture, line: 3, text: '    return 1;'},
        {file: includeCapture, line: 1, text: 'half4 Render() {}'},
    ), [unity, unity], env.io);
    assert.deepEqual([...result], [[assetCapture, asset], [includeCapture, include]]);
    assert.deepEqual(env.read, [asset, include]);
    assert.equal(env.visited.includes(assetCapture) || env.visited.includes(includeCapture), false);
});

test('rejects arbitrary, traversal, device and symlink-escaping paths without reading them', async t => {
    const env = await fixture(t);
    const unity = await env.project('One');
    const privateFile = path.join(env.root, 'Hidden.hlsl');
    const privateFolder = path.join(env.root, 'Private');
    await fs.mkdir(privateFolder);
    await fs.writeFile(privateFile, 'void frag() {}');
    await fs.writeFile(path.join(privateFolder, 'Hidden.hlsl'), 'void frag() {}');
    await fs.symlink(privateFile, path.join(unity, 'Assets', 'Escape.hlsl'), 'file');
    await fs.symlink(privateFolder, path.join(unity, 'Assets', 'EscapeDir'), 'junction');
    await fs.symlink(path.join(unity, 'ProjectSettings'), path.join(unity, 'Assets', 'Settings'), 'junction');
    const paths = [
        privateFile, 'Hidden.hlsl', 'Assets/../Hidden.hlsl', 'Assets/Sub/../../Hidden.hlsl',
        'Assets/./Hidden.hlsl', 'Assets/Settings/ProjectVersion.txt', 'Assets/Hidden.hlsl:stream',
        'C:Assets/Hidden.hlsl', String.raw`\\nas\share\Assets\Hidden.hlsl`,
        String.raw`\\?\C:\Assets\Hidden.hlsl`, String.raw`\\.\Assets\Hidden.hlsl`,
        'Assets/NUL.hlsl', 'Assets/LPT¹.hlsl', 'Assets/Escape.hlsl', 'Assets/EscapeDir/Hidden.hlsl',
    ];
    const result = await resolveCapturedShaderSources(trace(...paths.map(file => ({
        file, line: 1, text: 'void frag() {}',
    }))), [unity], env.io);
    assert.equal(result.size, 0);
    assert.deepEqual(env.read, []);
    assert.deepEqual(env.visited, [unity, path.join(unity, 'Assets', 'Escape.hlsl'),
        path.join(unity, 'Assets', 'EscapeDir', 'Hidden.hlsl')]);
});

test('requires all captured lines to match and rejects empty, absent, clipped and shifted evidence', async t => {
    const env = await fixture(t);
    const unity = await env.project('One');
    const capture = 'Assets/Trace.hlsl';
    const file = path.join(unity, capture);
    await fs.writeFile(file, 'old line\nverified line\n\n' + 'x'.repeat(350) + '\n');
    for (const sources of [
        [{line: 1, text: 'old line'}, {line: 2, text: 'different line'}],
        [{line: 2, text: 'old line'}],
        [{line: 3, text: ''}],
        [{line: 4, text: 'x'.repeat(350)}],
        [{line: 2, text: 'verified line'}, {line: 4}],
        [{line: 2, text: 'verified line'}, {line: 2, text: 'conflict'}],
    ]) {
        const result = await resolveCapturedShaderSources(trace(...sources.map(input => ({file: capture, ...input}))),
            [unity], env.io);
        assert.equal(result.size, 0);
    }
    const actual = await resolveCapturedShaderSources(trace({file: capture, line: 2}, {file: capture, line: 2,
        text: 'verified line'}), [unity], env.io);
    assert.equal(actual.get(capture), file);
});

test('selects only one matching canonical file and refuses dirty or ambiguous alternatives', async t => {
    const env = await fixture(t);
    const first = await env.project('One');
    const second = await env.project('Two');
    const rootAlias = path.join(env.root, 'Alias');
    await fs.symlink(first, rootAlias, 'junction');
    const captured = 'Assets/Shared.hlsl';
    const file1 = path.join(first, captured);
    const file2 = path.join(second, captured);
    const source = trace({file: captured, line: 1, text: 'shader body'});
    await fs.writeFile(file1, 'shader body');
    await fs.writeFile(file2, 'different body');
    assert.deepEqual([...await resolveCapturedShaderSources(source, [first, rootAlias, second], env.io)],
        [[captured, file1]]);

    const dirtyAware = {...env.io, getText: file => file === file2 ? Promise.resolve(undefined) : env.io.getText(file)};
    assert.equal((await resolveCapturedShaderSources(source, [first, second], dirtyAware)).size, 0);
    await fs.writeFile(file2, 'shader body');
    assert.equal((await resolveCapturedShaderSources(source, [first, second], env.io)).size, 0);
});

test('rejects multiple valid suffix mappings within the same workspace', async t => {
    const env = await fixture(t);
    const unity = await env.project('One');
    const captured = '/old/Build/Assets/Art/Assets/Shared.hlsl';
    const outer = path.join(unity, 'Assets', 'Art', 'Assets');
    await fs.mkdir(outer, {recursive: true});
    await fs.writeFile(path.join(outer, 'Shared.hlsl'), 'shader body');
    await fs.writeFile(path.join(unity, 'Assets', 'Shared.hlsl'), 'shader body');
    const result = await resolveCapturedShaderSources(trace({file: captured, line: 1, text: 'shader body'}),
        [unity], env.io);
    assert.equal(result.size, 0);
});
