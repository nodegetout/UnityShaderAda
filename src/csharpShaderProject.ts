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
    disabled?: {start: number; end: number}[];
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
    responses?: string[];
    projectData?: string;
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

export async function beeCompilations(root: string, version: string): Promise<EditorCompilation[]> {
    const bee = path.join(root, responseDirectory);
    const entries = (await readdir(bee).catch(() => [])).flatMap(name => {
        // Unity 2022 emits PDevDbg and P, while newer releases also use PDev and PRel.
        const match = /^\w+(EDbg|P(?:Dev|Rel)?(?:Dbg)?)\.dag\.outputdata$/.exec(name);
        return match ? [{name, configuration: match[1]}] : [];
    });
    const files = await Promise.all(entries.map(async ({name, configuration}) => {
        const output = path.join(bee, name);
        return {name, configuration, output, updated: await stat(output).then(value => value.mtimeMs, () => 0)};
    }));
    const contexts = new Map<string, EditorCompilation>();
    for (const {name, configuration, output} of files.sort((a, b) => b.updated - a.updated)) {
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
            const metadata = await readFile(input, 'utf8').then(text => JSON.parse(text)).catch(() => undefined);
            const editor = metadata?.['BeeBuildProgramCommon.Data.ConfigurationData'];
            if (typeof editor?.UnityVersion === 'string' && editor.UnityVersion !== version) continue;
            const editorDirectory = typeof editor?.EditorContentsPath === 'string' && path.isAbsolute(editor.EditorContentsPath)
                ? editor.EditorContentsPath : undefined;
            const target = metadata?.['ScriptCompilationBuildProgram.Data.ScriptCompilationData']?.BuildTarget;
            const key = configuration === 'EDbg' ? 'editor' : configuration + ':' + (target ?? name);
            if (!contexts.has(key)) contexts.set(key, {responses: [...new Set<string>(responses)], editorDirectory});
        } catch {
            // Bee can be regenerating the graph while the editor is running.
        }
    }
    const editor = contexts.get('editor');
    contexts.delete('editor');
    return editor ? [editor, ...contexts.values()] : [...contexts.values()];
}

export function mergeCsharpShaderConfigurations(configurations: readonly CsharpShaderProject[]): CsharpShaderProject {
    const byFile = new Map<string, ShaderUses[]>();
    for (const {files} of configurations) {
        for (const file of files) {
            const entries = byFile.get(file.file);
            if (entries) entries.push(file);
            else byFile.set(file.file, [file]);
        }
    }

    let failed = configurations.some(configuration => configuration.failed);
    const files: ShaderUses[] = [];
    for (const entries of byFile.values()) {
        const [first] = entries;
        if (entries.some(entry => entry.hash !== first.hash)) {
            failed = true;
            continue;
        }
        const uses = new Map<string, CsharpShaderName>();
        for (const entry of entries) {
            for (const use of entry.uses) {
                const start = use.expressionStart ?? use.start;
                const end = use.expressionEnd ?? use.end;
                const key = JSON.stringify([use.name, start, end]);
                if (uses.has(key)) continue;
                const renameBlocked = entries.some(other => {
                    const match = other.uses.find(candidate => candidate.name === use.name &&
                        (candidate.expressionStart ?? candidate.start) === start &&
                        (candidate.expressionEnd ?? candidate.end) === end);
                    if (!match) return !other.disabled?.some(span => span.start <= start && end <= span.end);
                    return match.renameBlocked || match.start !== use.start || match.end !== use.end ||
                        match.style !== use.style || JSON.stringify(match.parts) !== JSON.stringify(use.parts);
                });
                uses.set(key, {...use, renameBlocked});
            }
        }
        if (uses.size) files.push({file: first.file, hash: first.hash, uses: [...uses.values()].sort((a, b) => a.start - b.start)});
    }
    return {files, completion: configurations.find(config => config.completion)?.completion, failed: failed ? true : undefined};
}

async function msbuildCompilations(root: string): Promise<EditorCompilation[]> {
    const msbuild = path.join(root, 'Library', 'MSBuild');
    const data = path.join(msbuild, 'ProjectData');
    const entries = (await readdir(data).catch(() => [])).filter(file => /^(Editor|Player)(Debug|Release)\.json$/.test(file));
    if (!entries.length) return [];
    const location = await readFile(path.join(msbuild, 'unitylocation.txt'), 'utf8').then(text => text.trim())
        .catch(() => undefined);
    const editorDirectory = location && path.isAbsolute(location) ? location : undefined;
    return entries.sort().map(file => ({projectData: path.join(data, file), editorDirectory}));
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
    const bee = await beeCompilations(root, version);
    const contexts = bee.length ? bee : await msbuildCompilations(root);
    if (!contexts.length) return;
    const worker = await compiler(await localEditorDirectory(version));
    if (!worker) return;
    const overlays = Object.fromEntries(drafts.filter(draft => /\.cs$/i.test(draft.file))
        .map(draft => [draft.file, draft.text]));
    const configurations: CsharpShaderProject[] = [];
    // Each graph gets its own compilation and assembly references. The helper reads the compiler
    // arguments as data and does not run project builds or analyzers.
    for (const context of contexts) {
        if (!context.projectData && !context.responses?.length) continue;
        const result = await run(worker, JSON.stringify({root, ...context, file, offset, drafts: overlays}))
            .catch(() => ({files: [], failed: true as const}));
        configurations.push(result);
    }
    return mergeCsharpShaderConfigurations(configurations);
}

export function matchesCsharpSource(result: ShaderUses, text: string) {
    return result.hash === createHash('sha256').update(text).digest('hex');
}

export async function disposeCsharpShaderCompilers() {
    await Promise.all([...tempDirectories].map(directory => rm(directory, {recursive: true, force: true}).catch(() => undefined)));
}
