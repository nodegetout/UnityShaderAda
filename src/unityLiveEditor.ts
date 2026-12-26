import {createHash} from 'node:crypto';
import {readFile, realpath} from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type {LanguageClient} from 'vscode-languageclient/node';
import {compilerDiagnostics, unityProjectForUri} from './unityDiagnostics';
import {isUnityLiveMaterialPath, requestUnityLive, unityLiveMaterialHash, UnityLiveResponse} from './unityLiveClient';
import {selectedVariantMacros} from './variantGroups';
import {VariantState, variantRequests} from './variantProtocol';
import {unityShaderPreview} from './unityShaderPreview';
import {shouldRefreshLivePreview} from './livePreviewRefresh';

const source = 'Unity live compiler';
const shaderSource = /\.(?:shader|cginc|hlsl|hlslinc|hlsli|glslinc)$/i;

interface CompileSelection {
    uri?: vscode.Uri;
    passIndex?: number;
    keywords?: string[];
    materialAssetPath?: string;
}

interface PreviewTarget {
    shaderPath: string;
    projectRoot: string;
    materialPath?: string;
}

interface PreviewRecipe extends PreviewTarget {
    uri: vscode.Uri;
    passIndex: number;
    passName: string;
    keywords?: string[];
    materialAssetPath?: string;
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
    let active: AbortController | undefined;
    let projectFolder: string | undefined;
    let rendering: PreviewTarget | undefined;
    let recipe: PreviewRecipe | undefined;
    let previewRevision = 0;
    let pending: PreviewRecipe | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let materialWatcher: vscode.FileSystemWatcher | undefined;
    let watchedMaterial: string | undefined;

    function cancelRefresh() {
        pending = undefined;
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined;
    }

    const preview = unityShaderPreview(() => {
        previewRevision++;
        recipe = undefined;
        watchMaterial(undefined);
        cancelRefresh();
        if (rendering) active?.abort();
    });

    const clear = () => {
        active?.abort();
        projectFolder = undefined;
        rendering = undefined;
        diagnostics.clear();
    };

    function autoRefreshEnabled(derived: PreviewRecipe) {
        return vscode.workspace.getConfiguration('unityShaderAda', derived.uri).get<boolean>('livePreview.autoRefresh', false);
    }

    async function changed(uri: vscode.Uri) {
        const isShaderSource = shaderSource.test(uri.fsPath);
        if (uri.scheme !== 'file' || (!isShaderSource && !/\.mat$/i.test(uri.fsPath))) return;
        const displayed = recipe;
        const revision = previewRevision;
        const inFlight = rendering;
        const request = active;
        const folder = projectFolder;
        const root = (displayed || inFlight) && await unityProjectForUri(uri);
        const change = {filePath: uri.fsPath, projectRoot: root};
        if (displayed && displayed === recipe && revision === previewRevision && shouldRefreshLivePreview(displayed, change)) {
            const status = isShaderSource ? 'Save the changed shader source to refresh the preview.' : 'The preview material changed.';
            preview.invalidate(autoRefreshEnabled(displayed) ? status : undefined);
        }
        if (inFlight && inFlight === rendering && shouldRefreshLivePreview(inFlight, change)) clear();
        if (isShaderSource && !inFlight && !rendering && request === active && folder && folder === projectFolder) {
            const relative = path.relative(folder, uri.fsPath);
            if (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep)) clear();
        }
    }

    function refreshIfReady() {
        if (!pending || timer !== undefined || active) return;
        const next = pending;
        pending = undefined;
        if (recipe !== next || !preview.open || !autoRefreshEnabled(next)) return;
        if (vscode.workspace.textDocuments.some(doc => doc.uri.toString() === next.uri.toString() && doc.isDirty)) return;
        void requestPass('render', {uri: next.uri, keywords: next.keywords}, next);
    }

    async function saved(uri: vscode.Uri) {
        const next = recipe;
        if (!next || !preview.open || !autoRefreshEnabled(next) || uri.scheme !== 'file' ||
            (!shaderSource.test(uri.fsPath) && !/\.mat$/i.test(uri.fsPath))) return;
        const projectRoot = await unityProjectForUri(uri);
        if (recipe !== next || !preview.open || !shouldRefreshLivePreview(next, {filePath: uri.fsPath, projectRoot})) return;
        cancelRefresh();
        pending = next;
        timer = setTimeout(() => { timer = undefined; refreshIfReady(); }, 200);
    }

    function watchMaterial(filename: string | undefined) {
        if (filename === watchedMaterial) return;
        materialWatcher?.dispose();
        materialWatcher = undefined;
        watchedMaterial = filename;
        if (!filename) return;
        const pattern = new vscode.RelativePattern(vscode.Uri.file(path.dirname(filename)), '*');
        const watcher = materialWatcher = vscode.workspace.createFileSystemWatcher(pattern);
        const update = (uri: vscode.Uri) => {
            if (watcher !== materialWatcher || path.relative(filename, uri.fsPath) !== '') return;
            void changed(uri).then(() => {
                if (watcher === materialWatcher) return saved(uri);
            }).catch(reportEventError);
        };
        watcher.onDidChange(update);
        watcher.onDidCreate(update);
        watcher.onDidDelete(update);
    }

    function reportFailure(message: string, refresh?: PreviewRecipe) {
        if (refresh) {
            if (refresh === recipe) preview.invalidate(message);
        } else {
            void vscode.window.showWarningMessage(message);
        }
    }

    async function requestPass(action: 'compile' | 'render', options: CompileSelection = {}, refresh?: PreviewRecipe,
        useMaterialSelection = false) {
        const verb = action === 'render' ? 'preview' : 'compile';
        const editor = vscode.window.activeTextEditor;
        const uri = options.uri ?? editor?.document.uri;
        if (!uri || uri.scheme !== 'file' || !/\.shader$/i.test(uri.fsPath)) {
            void vscode.window.showWarningMessage(`Open a saved Unity .shader asset to ${verb} a pass.`);
            return;
        }

        if (action === 'render' && !refresh) cancelRefresh();
        clear();
        const operation = new AbortController();
        active = operation;
        const signal = operation.signal;
        const title = useMaterialSelection ? 'Preview Shader Pass with Unity Material'
            : action === 'render' ? 'Preview Shader Pass in Unity' : 'Compile Shader Pass in Unity';
        const requestOptions = {signal, timeoutMs: 60000};
        try {
            const {project, root, assetPath, doc} = await liveShader(uri);
            signal.throwIfAborted();
            projectFolder = project;
            if (action === 'render') rendering = {shaderPath: uri.fsPath, projectRoot: project};
            const version = doc.version;
            const sha = await savedHash(uri.fsPath);
            const position = editor?.document === doc ? editor.selection.active : undefined;
            let materialAssetPath = action === 'render' ? refresh?.materialAssetPath ?? options.materialAssetPath : undefined;
            let materialSha256: string | undefined;
            let materialPath: string | undefined;
            const checked = async (result: UnityLiveResponse) => {
                signal.throwIfAborted();
                if (doc.isDirty || doc.version !== version || sha !== await savedHash(uri.fsPath) ||
                    (result.sourceSha256 && result.sourceSha256 !== sha))
                    throw new Error('The shader source changed before Unity returned its result.');
                if (materialAssetPath && materialSha256 !== await unityLiveMaterialHash(root, materialAssetPath))
                    throw new Error('The Material changed before Unity returned its result.');
                signal.throwIfAborted();
            };
            if (useMaterialSelection && materialAssetPath === undefined) {
                const selected = await requestUnityLive(root, {operation: 'materials', assetPath, sourceSha256: sha}, requestOptions);
                await checked(selected);
                if (!selected.ok) throw new Error(selected.error || 'Unity could not read the selected Materials.');
                const candidates = new Map((selected.materials ?? []).filter(item => isUnityLiveMaterialPath(item.assetPath))
                    .map(item => [item.assetPath, {label: item.name || path.basename(item.assetPath), description: item.assetPath}]));
                if (!candidates.size) throw new Error('Select a saved Material under Assets that uses this Shader, or an object using that Material.');
                const choices = [...candidates.values()];
                materialAssetPath = (choices.length === 1 ? choices[0] : await vscode.window.showQuickPick(choices,
                    {placeHolder: 'Choose a Material from the Unity selection'}))?.description;
                if (!materialAssetPath) return;
            }
            if (materialAssetPath !== undefined) {
                try {
                    materialSha256 = await unityLiveMaterialHash(root, materialAssetPath);
                } catch (error) {
                    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('The saved Material is unavailable.');
                    throw error;
                }
                materialPath = path.join(project, ...materialAssetPath.split('/'));
                if (rendering) rendering.materialPath = materialPath;
            }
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
            const send = async (passIndex?: number, keywords?: string[]) => {
                const result = await requestUnityLive(root, {
                    operation: passIndex === undefined ? 'inspect' : action,
                    assetPath, sourceSha256: sha, passIndex, keywords,
                    ...(passIndex === undefined ? {} : {materialAssetPath, materialSha256})
                }, requestOptions);
                await checked(result);
                return result;
            };
            const run = (passIndex?: number, keywords?: string[]) => refresh ? send(passIndex, keywords) : vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification, title, cancellable: true
            }, async (_, token) => {
                const cancel = token.onCancellationRequested(() => operation.abort());
                try {
                    return await send(passIndex, keywords);
                } finally {
                    cancel.dispose();
                }
            });

            const inspected = await run();
            const passes = inspected.passes ?? [];
            if (!inspected.ok || !passes.length) {
                await report(inspected);
                reportFailure(inspected.error || 'Unity reported no available shader passes.', refresh);
                return inspected;
            }
            const choices = passes.map(pass => ({...pass, label: `${pass.index + 1}. ${pass.name || 'Unnamed Pass'}`}));
            const named = refresh?.passName ? choices.filter(item => item.name.toUpperCase() === refresh.passName.toUpperCase()) : [];
            const selected = refresh ? (named.length === 1 ? named[0] : choices.find(item =>
                item.index === refresh.passIndex && item.name === refresh.passName)) : options.passIndex === undefined
                ? await vscode.window.showQuickPick(choices, {placeHolder: `Select the Unity Pass to ${verb}`})
                : choices.find(item => item.index === options.passIndex);
            if (!selected) {
                if (refresh) reportFailure('The preview Pass changed. Select a Pass to preview again.', refresh);
                return;
            }
            await checked(inspected);

            let keywords = options.keywords;
            const passName = selected.name.toUpperCase();
            if (!materialAssetPath && keywords === undefined && position && passName &&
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
                if (!result.preview) void vscode.window.showInformationMessage(message);
                else if (!refresh || (preview.open && recipe === refresh)) {
                    const next = {uri, shaderPath: uri.fsPath, projectRoot: project, passIndex: selected.index,
                        passName: selected.name, keywords: materialAssetPath ? keywords : result.keywords ?? keywords ?? [],
                        materialPath, materialAssetPath};
                    recipe = refresh ? Object.assign(refresh, next) : next;
                    watchMaterial(materialPath);
                    previewRevision++;
                    preview.show(assetPath, selected.label, result.preview, result.keywords, !refresh, materialAssetPath);
                }
            } else {
                reportFailure(result.error || `Unity could not ${verb} the selected pass.`, refresh);
            }
            return result;
        } catch (error) {
            if (signal.aborted) return;
            const message = (error as NodeJS.ErrnoException).code === 'ENOENT'
                ? 'Open this project in Unity with the UnityShaderAda Live Testing package installed.'
                : error instanceof Error ? error.message : String(error);
            output.appendLine(message);
            reportFailure(message, refresh);
        } finally {
            if (active === operation) {
                active = undefined;
                rendering = undefined;
                refreshIfReady();
            }
        }
    }

    const reportEventError = (error: unknown) => output.appendLine(error instanceof Error ? error.message : String(error));
    context.subscriptions.push({dispose() { watchMaterial(undefined); cancelRefresh(); clear(); }}, diagnostics, output, preview,
        vscode.workspace.onDidChangeTextDocument(event => {
            if (event.contentChanges.length) void changed(event.document.uri).catch(reportEventError);
        }),
        vscode.workspace.onDidSaveTextDocument(doc => { void saved(doc.uri).catch(reportEventError); }),
        vscode.commands.registerCommand('unityShaderAda.compileShaderPass', (options?: CompileSelection) => requestPass('compile', options)),
        vscode.commands.registerCommand('unityShaderAda.previewShaderPass', (options?: CompileSelection) => requestPass('render', options)),
        vscode.commands.registerCommand('unityShaderAda.previewShaderPassWithMaterial',
            (options?: CompileSelection) => requestPass('render', options, undefined, true))
    );
    return clear;
}
