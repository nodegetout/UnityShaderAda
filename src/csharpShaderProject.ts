import {execFile, spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFile, mkdtemp, readFile, readdir, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import * as path from 'node:path';
import {promisify} from 'node:util';
import type {CsharpShaderName, CsharpShaderCompletionPart} from './csharpShaderNames';
import {macEditorIncludes, windowsEditorIncludes} from './hub';

const exec = promisify(execFile);
const responseDirectory = path.join('Library', 'Bee');
const compilerDirectory = path.resolve(__dirname, '..', 'tools', 'csharp-shader-symbols');

interface Compiler {
    dotnet: string;
    program: string;
}

interface ShaderUses {
    file: string;
    hash: string;
    uses: CsharpShaderName[];
}

export interface CsharpShaderProject {
    files: ShaderUses[];
    completion?: CsharpShaderCompletionPart;
    failed?: true;
}

interface Query {
    root: string;
    version: string;
    drafts: readonly {file: string; text: string}[];
    file?: string;
    offset?: number;
}

const compilers = new Map<string, Promise<Compiler | undefined>>();
const tempDirectories = new Set<string>();

interface EditorCompilation {
    responses: string[];
    editorDirectory?: string;
}

async function localEditorDirectory(version: string) {
    const includes = process.platform === 'darwin' ? await macEditorIncludes(version)
        : process.platform === 'win32' ? await windowsEditorIncludes(version) : undefined;
    if (includes) {
        const parent = path.dirname(includes);
        return path.basename(parent) === 'Resources' ? path.dirname(parent) : parent;
    }
}

async function editorCompilation(root: string): Promise<EditorCompilation | undefined> {
    const bee = path.join(root, responseDirectory);
    const entries = (await readdir(bee).catch(() => [])).filter(name => /^\w+EDbg\.dag\.outputdata$/.test(name));
    const files = await Promise.all(entries.map(async name => {
        const output = path.join(bee, name);
        return {output, updated: await stat(output).then(value => value.mtimeMs, () => 0)};
    }));
    for (const {output} of files.sort((a, b) => b.updated - a.updated)) {
        const raw = await readFile(output, 'utf8').catch(() => undefined);
        if (!raw) continue;
        try {
            const data = JSON.parse(raw)['ScriptCompilationBuildProgram.Data.ScriptCompilationData_Out'];
            if (!Array.isArray(data?.Assemblies)) continue;
            const responses = data.Assemblies.flatMap((entry: {ScriptUpdaterRsp?: unknown}) => {
                if (typeof entry.ScriptUpdaterRsp !== 'string' || !entry.ScriptUpdaterRsp.endsWith('.rsp')) return [];
                const file = path.resolve(root, entry.ScriptUpdaterRsp);
                const artifact = path.relative(path.join(bee, 'artifacts'), file);
                return path.isAbsolute(artifact) || artifact.startsWith('..') ? [] : [file];
            });
            if (responses.length !== data.Assemblies.length) continue;
            const input = output.replace(/\.dag\.outputdata$/, '-inputdata.json');
            const editorDirectory = await readFile(input, 'utf8').then(text => {
                const directory = JSON.parse(text)['BeeBuildProgramCommon.Data.ConfigurationData']?.EditorContentsPath;
                return typeof directory === 'string' && path.isAbsolute(directory) ? directory : undefined;
            }).catch(() => undefined);
            return {responses: [...new Set<string>(responses)], editorDirectory};
        } catch {
            // Bee can be regenerating the graph while the editor is running.
        }
    }
}

async function prepareCompiler(dotnet: string): Promise<Compiler | undefined> {
    const listing = await exec(dotnet, ['--list-sdks'], {cwd: tmpdir(), timeout: 5_000})
        .catch(() => undefined);
    if (!listing) return;
    const sdks = listing.stdout.split(/\r?\n/).flatMap(line => {
        const match = /^(\d+)\.(\d+)\.(\d+) \[(.+)\]$/.exec(line);
        return match && Number(match[1]) >= 8
            ? [{major: +match[1], minor: +match[2], patch: +match[3], directory: match[4]}] : [];
    }).sort((a, b) => b.major - a.major || b.minor - a.minor || b.patch - a.patch);
    const sdk = sdks[0];
    if (!sdk) return;
    const roslyn = path.join(sdk.directory, `${sdk.major}.${sdk.minor}.${sdk.patch}`, 'Roslyn', 'bincore');
    const packs = path.resolve(sdk.directory, '..', 'packs', 'Microsoft.NETCore.App.Ref');
    const target = (await readdir(packs)).filter(name => name.startsWith(sdk.major + '.')).sort().at(-1);
    if (!target) return;
    const framework = path.join(packs, target, 'ref', `net${sdk.major}.0`);
    const libs = (await readdir(framework)).filter(file => file.endsWith('.dll')).map(file => path.join(framework, file));
    const assemblies = ['Microsoft.CodeAnalysis.dll', 'Microsoft.CodeAnalysis.CSharp.dll'];
    const directory = await mkdtemp(path.join(tmpdir(), 'unityshaderada-roslyn-'));
    tempDirectories.add(directory);
    const program = path.join(directory, 'ShaderSymbols.dll');
    const flags = [
        '-nologo', '-target:exe', '-nullable:enable', `-out:"${program}"`, '-nostdlib+',
        ...[...libs, ...assemblies.map(file => path.join(roslyn, file))].map(file => `-reference:"${file}"`),
        `"${path.join(compilerDirectory, 'Program.cs')}"`,
    ];
    const response = path.join(directory, 'build.rsp');
    await writeFile(response, flags.join('\n'));
    await exec(dotnet, [path.join(roslyn, 'csc.dll'), '@' + response], {cwd: directory, timeout: 30_000});
    await Promise.all([
        copyFile(path.join(roslyn, 'csc.runtimeconfig.json'), path.join(directory, 'ShaderSymbols.runtimeconfig.json')),
        ...assemblies.map(file => copyFile(path.join(roslyn, file), path.join(directory, file)))
    ]);
    return {dotnet, program};
}

async function compiler(editor: string | undefined) {
    const executableName = process.platform === 'win32' ? 'dotnet.exe' : 'dotnet';
    const bundled = editor ? path.join(editor, 'Resources', 'Scripting', 'DotNetSdk', executableName) : undefined;
    const defaultRoot = process.platform === 'darwin' ? '/usr/local/share/dotnet'
        : process.platform === 'win32' ? path.join(process.env.ProgramFiles || 'C:/Program Files', 'dotnet')
        : '/usr/share/dotnet';
    for (const executable of [bundled, 'dotnet', path.join(defaultRoot, executableName)]) {
        if (!executable) continue;
        if (!compilers.has(executable)) compilers.set(executable, prepareCompiler(executable).catch(() => undefined));
        const result = await compilers.get(executable);
        if (result) return result;
    }
}

function run(compiler: Compiler, payload: string) {
    return new Promise<CsharpShaderProject>((resolve, reject) => {
        const child = spawn(compiler.dotnet, [compiler.program], {cwd: path.dirname(compiler.program), timeout: 30_000});
        const chunks: Uint8Array[] = [];
        let length = 0;
        child.stdout.on('data', (chunk: Buffer) => {
            length += chunk.length;
            if (length <= 32 * 1024 * 1024) chunks.push(chunk);
            else child.kill();
        });
        child.stderr.resume();
        child.on('error', reject);
        child.on('close', code => {
            if (code !== 0) return reject(new Error('Roslyn exited with ' + code));
            try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
            catch (error) { reject(error); }
        });
        child.stdin.on('error', reject);
        child.stdin.end(payload);
    });
}

export async function csharpShaderProject({root, version, drafts, file, offset}: Query): Promise<CsharpShaderProject | undefined> {
    const context = await editorCompilation(root);
    if (!context) return;
    if (!context.responses.length) return {files: []};
    const worker = await compiler(await localEditorDirectory(version));
    if (!worker) return;
    const overlays = Object.fromEntries(drafts.filter(draft => /\.cs$/i.test(draft.file))
        .map(draft => [draft.file, draft.text]));
    // The helper reads Unity's compiler arguments as data. It does not run project builds or analyzers.
    return run(worker, JSON.stringify({root, ...context, file, offset, drafts: overlays}))
        .catch(() => ({files: [], failed: true as const}));
}

export function matchesCsharpSource(result: ShaderUses, text: string) {
    return result.hash === createHash('sha256').update(text).digest('hex');
}

export async function disposeCsharpShaderCompilers() {
    await Promise.all([...tempDirectories].map(directory => rm(directory, {recursive: true, force: true}).catch(() => undefined)));
}
