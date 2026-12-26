import {readFile, realpath, stat} from 'node:fs/promises';
import {homedir} from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {resolveInclude} from './includes';
import {parseUnityShaderLog, UnityShaderLogDiagnostic} from './unityShaderLog';

const importCommand = 'unityShaderAda.importUnityCompilerLog';

function isInside(root: string, file: string): boolean {
    const relative = path.relative(root, file);
    return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

async function findProject(): Promise<string | undefined> {
    const folders = vscode.workspace.workspaceFolders?.filter(folder => folder.uri.scheme === 'file') ?? [];
    const active = vscode.window.activeTextEditor?.document.uri;
    const project = active && await unityProjectForUri(active);
    if (project) return project;

    const candidates = [];
    for (const folder of folders) {
        if (await isFile(path.join(folder.uri.fsPath, 'ProjectSettings', 'ProjectVersion.txt')))
            candidates.push(folder.uri.fsPath);
    }
    if (candidates.length < 2) return candidates[0];
    return vscode.window.showQuickPick(candidates, {placeHolder: 'Select the Unity project that produced this log'});
}

export async function unityProjectForUri(uri: vscode.Uri): Promise<string | undefined> {
    const owner = vscode.workspace.getWorkspaceFolder(uri);
    if (uri.scheme !== 'file' || owner?.uri.scheme !== 'file') return;
    let directory = path.dirname(uri.fsPath);
    while (isInside(owner.uri.fsPath, directory)) {
        if (await isFile(path.join(directory, 'ProjectSettings', 'ProjectVersion.txt'))) return directory;
        const parent = path.dirname(directory);
        if (parent === directory) break;
        directory = parent;
    }
}

function isFile(file: string): Promise<boolean> {
    return stat(file).then(info => info.isFile(), () => false);
}

function defaultLog(): vscode.Uri {
    if (process.platform === 'darwin') return vscode.Uri.file(path.join(homedir(), 'Library', 'Logs', 'Unity', 'Editor.log'));
    if (process.platform === 'win32') {
        const local = process.env.LOCALAPPDATA ?? path.join(homedir(), 'AppData', 'Local');
        return vscode.Uri.file(path.join(local, 'Unity', 'Editor', 'Editor.log'));
    }
    return vscode.Uri.file(path.join(homedir(), '.config', 'unity3d', 'Editor.log'));
}

async function matchesProject(log: string, root: string): Promise<boolean> {
    const reported = [...log.matchAll(/^(?:Successfully changed project path to:|Project path:)[ \t]*(.+)$/gim)]
        .map(match => match[1].trim());
    if (!reported.length) {
        reported.push(...[...log.matchAll(/^[ \t]*-projectPath(?:[ \t]+|\r?\n)([^\r\n]+)$/gim)].map(match => match[1].trim()));
    }
    for (const value of new Set(reported)) {
        const candidate = value.replace(/^(["'])(.*)\1$/, '$2');
        if (!path.isAbsolute(candidate) || await realpath(candidate).catch(() => undefined) !== root) return false;
    }
    return true;
}

async function sourcePath(entry: UnityShaderLogDiagnostic, root: string): Promise<string | undefined> {
    const spec = entry.file.replace(/\\/g, '/');
    if (spec.split('/').includes('..')) return;
    if (path.win32.isAbsolute(spec) && !path.isAbsolute(spec)) return;
    let file = path.resolve(root, spec);
    if (spec.startsWith('Packages/') && !await isFile(file)) {
        const resolved = await resolveInclude(spec, path.join(root, 'Assets', '_'), root);
        if (!resolved) return;
        file = resolved;
    }
    if (!isInside(root, file)) return;
    const canonical = await realpath(file).catch(() => undefined);
    if (canonical && isInside(root, canonical) && await isFile(canonical)) return canonical;
}

export async function compilerDiagnostics(entries: readonly UnityShaderLogDiagnostic[], root: string,
    source: string, savedOnly = false) {
    const grouped = new Map<string, vscode.Diagnostic[]>();
    for (const entry of entries) {
        if (entry.line < 1) continue;
        const file = await sourcePath(entry, root);
        if (!file) continue;
        const uri = vscode.Uri.file(file);
        const key = uri.toString();
        const doc = await vscode.workspace.openTextDocument(uri);
        if ((savedOnly && doc.isDirty) || entry.line > doc.lineCount) continue;
        const line = doc.lineAt(entry.line - 1);
        if (entry.column !== undefined && entry.column > line.text.length + 1) continue;
        const range = entry.column === undefined ? line.range :
            new vscode.Range(line.lineNumber, entry.column - 1,
                line.lineNumber, Math.min(entry.column, line.text.length));
        const severity = entry.severity === 'error' ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning;
        const diagnostic = new vscode.Diagnostic(range, entry.message, severity);
        diagnostic.source = source;
        const items = grouped.get(key) ?? [];
        items.push(diagnostic);
        grouped.set(key, items);
    }
    return grouped;
}

export function setupUnityDiagnostics(context: vscode.ExtensionContext, clearLive: () => void) {
    const collection = vscode.languages.createDiagnosticCollection('Unity compiler');
    context.subscriptions.push(
        collection,
        vscode.commands.registerCommand('unityShaderAda.clearUnityCompilerDiagnostics', () => {
            collection.clear();
            clearLive();
        }),
        vscode.commands.registerCommand(importCommand, async (logUri?: vscode.Uri) => {
            try {
                const project = await findProject();
                if (!project) {
                    void vscode.window.showWarningMessage('Open a Unity project to import its shader compiler log.');
                    return;
                }
                const log = logUri ?? (await vscode.window.showOpenDialog({
                    defaultUri: defaultLog(),
                    canSelectFiles: true, canSelectFolders: false, canSelectMany: false,
                    filters: {'Unity log files': ['log', 'txt']},
                    openLabel: 'Import Unity Compiler Log'
                }))?.[0];
                if (!log || log.scheme !== 'file') return;
                const root = await realpath(project);
                const text = await readFile(log.fsPath, 'utf8');
                if (!await matchesProject(text, root)) {
                    void vscode.window.showWarningMessage('The Unity log reports a different project path.');
                    return;
                }

                const grouped = await compilerDiagnostics(parseUnityShaderLog(text), root, 'Unity compiler');
                collection.clear();
                let count = 0;
                for (const [uri, items] of grouped) {
                    collection.set(vscode.Uri.parse(uri), items);
                    count += items.length;
                }
                void vscode.window.showInformationMessage('Imported ' + count + ' Unity shader compiler diagnostics.');
                return count;
            } catch (error) {
                void vscode.window.showErrorMessage('Could not import the Unity compiler log: ' + String(error));
            }
        })
    );
}
