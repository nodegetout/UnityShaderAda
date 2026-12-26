import {createHash} from 'node:crypto';
import {readFile, realpath} from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type {LanguageClient} from 'vscode-languageclient/node';
import {compilerDiagnostics, unityProjectForUri} from './unityDiagnostics';
import {requestUnityLive, UnityLiveResponse} from './unityLiveClient';
import {selectedVariantMacros} from './variantGroups';
import {VariantState, variantRequests} from './variantProtocol';
import {unityShaderPreview} from './unityShaderPreview';

const source = 'Unity live compiler';
const shaderSource = /\.(?:shader|cginc|hlsl|hlslinc|hlsli|glslinc)$/i;

interface CompileSelection {
    uri?: vscode.Uri;
    passIndex?: number;
    keywords?: string[];
}

export async function savedHash(file: string) {
    return createHash('sha256').update(await readFile(file)).digest('hex');
}

export async function liveShader(uri: vscode.Uri) {
    const project = await unityProjectForUri(uri);
    const assetPath = project && path.relative(project, uri.fsPath).split(path.sep).join('/');
    if (!project || !assetPath?.startsWith('Assets/') || !/\.shader$/i.test(assetPath))
        throw new Error('Open the Unity project that owns this shader under its Assets folder.');
    const doc = await vscode.workspace.openTextDocument(uri);
    if (doc.isDirty) throw new Error('Save the shader before requesting its data from Unity.');
    return {project, root: await realpath(project), assetPath, doc};
}

export function setupUnityLiveEditor(context: vscode.ExtensionContext, client: LanguageClient) {
    const diagnostics = vscode.languages.createDiagnosticCollection(source);
    const output = vscode.window.createOutputChannel('Unity Shader Live Testing');
    const preview = unityShaderPreview();
    let active: AbortController | undefined;
    let projectFolder: string | undefined;

    const clear = () => {
        active?.abort();
        projectFolder = undefined;
        diagnostics.clear();
    };

    const invalidate = (uri: vscode.Uri) => {
        if (uri.scheme !== 'file' || !shaderSource.test(uri.fsPath)) return;
        preview.invalidate(uri.fsPath);
        if (!projectFolder) return;
        const relative = path.relative(projectFolder, uri.fsPath);
        if (!path.isAbsolute(relative) && !relative.startsWith('..' + path.sep)) clear();
    };

    async function requestPass(action: 'compile' | 'render', options: CompileSelection = {}) {
        const verb = action === 'render' ? 'preview' : 'compile';
        const editor = vscode.window.activeTextEditor;
        const uri = options.uri ?? editor?.document.uri;
        if (!uri || uri.scheme !== 'file' || !/\.shader$/i.test(uri.fsPath)) {
            void vscode.window.showWarningMessage(`Open a saved Unity .shader asset to ${verb} a pass.`);
            return;
        }

        clear();
        const operation = new AbortController();
        active = operation;
        const signal = operation.signal;
        const title = action === 'render' ? 'Preview Shader Pass in Unity' : 'Compile Shader Pass in Unity';
        const requestOptions = {signal, timeoutMs: 60000};
        try {
            const {project, root, assetPath, doc} = await liveShader(uri);
            signal.throwIfAborted();
            projectFolder = project;
            const version = doc.version;
            const sha = await savedHash(uri.fsPath);
            const position = editor?.document === doc ? editor.selection.active : undefined;
            const checked = async (result: UnityLiveResponse) => {
                signal.throwIfAborted();
                if (doc.isDirty || doc.version !== version || sha !== await savedHash(uri.fsPath) ||
                    (result.sourceSha256 && result.sourceSha256 !== sha))
                    throw new Error('The shader source changed before Unity returned its result.');
                signal.throwIfAborted();
            };
            const report = async (result: UnityLiveResponse) => {
                const entries = result.diagnostics ?? [];
                const grouped = await compilerDiagnostics(entries, root, source, true);
                await checked(result);
                diagnostics.clear();
                for (const [file, items] of grouped) diagnostics.set(vscode.Uri.parse(file), items);
                output.appendLine(assetPath);
                if (result.error) output.appendLine(result.error);
                for (const entry of entries) {
                    output.appendLine(`${entry.severity}: ${entry.file}:${entry.line}: ${entry.message}`);
                }
            };
            const run = (passIndex?: number, keywords?: string[]) => vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification, title, cancellable: true
            }, async (_, token) => {
                const cancel = token.onCancellationRequested(() => operation.abort());
                try {
                    const result = await requestUnityLive(root, {
                        operation: passIndex === undefined ? 'inspect' : action,
                        assetPath, sourceSha256: sha, passIndex, keywords
                    }, requestOptions);
                    await checked(result);
                    return result;
                } finally {
                    cancel.dispose();
                }
            });

            const inspected = await run();
            const passes = inspected.passes ?? [];
            if (!inspected.ok || !passes.length) {
                await report(inspected);
                void vscode.window.showWarningMessage(inspected.error || 'Unity reported no available shader passes.');
                return inspected;
            }
            const choices = passes.map(pass => ({...pass, label: `${pass.index + 1}. ${pass.name || 'Unnamed Pass'}`}));
            const selected = options.passIndex === undefined
                ? await vscode.window.showQuickPick(choices, {placeHolder: `Select the Unity Pass to ${verb}`})
                : choices.find(item => item.index === options.passIndex);
            if (!selected) return;
            await checked(inspected);

            let keywords = options.keywords;
            const passName = selected.name.toUpperCase();
            if (keywords === undefined && position && passName &&
                passes.filter(pass => pass.name.toUpperCase() === passName).length === 1) {
                const variant = await client.sendRequest<VariantState>(variantRequests.state, {
                    uri: uri.toString(), position
                });
                if (variant.analyzing && variant.pass?.passName?.toUpperCase() === passName) {
                    keywords = [...selectedVariantMacros(variant.groups, variant.selections).keys()];
                }
            }

            const result = await run(selected.index, keywords);
            await report(result);
            if (result.ok && result.compiled) {
                const suffix = result.keywords?.length ? ' with ' + result.keywords.join(', ') : '';
                const message = (action === 'render' ? 'Unity rendered ' : 'Unity compiled ') + selected.label + suffix + '.';
                output.appendLine(message);
                if (result.preview) preview.show(project, assetPath, selected.label, result.preview, result.keywords);
                else void vscode.window.showInformationMessage(message);
            } else {
                void vscode.window.showWarningMessage(result.error || `Unity could not ${verb} the selected pass.`);
            }
            return result;
        } catch (error) {
            if (signal.aborted) return;
            const message = (error as NodeJS.ErrnoException).code === 'ENOENT'
                ? 'Open this project in Unity with the UnityShaderAda Live Testing package installed.'
                : error instanceof Error ? error.message : String(error);
            output.appendLine(message);
            void vscode.window.showWarningMessage(message);
        } finally {
            if (active === operation) active = undefined;
        }
    }

    context.subscriptions.push({dispose: clear}, diagnostics, output, preview,
        vscode.workspace.onDidChangeTextDocument(event => {
            if (event.contentChanges.length) invalidate(event.document.uri);
        }),
        vscode.commands.registerCommand('unityShaderAda.compileShaderPass', (options?: CompileSelection) => requestPass('compile', options)),
        vscode.commands.registerCommand('unityShaderAda.previewShaderPass', (options?: CompileSelection) => requestPass('render', options))
    );
    return clear;
}
