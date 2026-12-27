import {createHash} from 'node:crypto';
import {readFile, realpath} from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type {LanguageClient} from 'vscode-languageclient/node';
import {compilerDiagnostics, unityProjectForUri} from './unityDiagnostics';
import {defaultUnityLiveCamera, isUnityLiveCamera, isUnityLiveMaterialPath, isUnityLiveMeshPath, isUnityLiveScenePath, requestUnityLive,
    unityLiveMaterialHash, unityLiveMeshHash, unityLiveSceneHash, UnityLiveCamera, UnityLiveMeshSelection, UnityLiveRequest, UnityLiveResponse,
    UnityLiveSceneCamera
} from './unityLiveClient';
import {selectedVariantMacros} from './variantGroups';
import {type IncludeCompileOwner, VariantState, variantRequests} from './variantProtocol';
import {computeKernelContexts} from './computeKernels';
import {unityShaderPreview} from './unityShaderPreview';
import {LivePreviewSource, matchSavedSceneCamera, shouldRefreshLivePreview} from './livePreviewRefresh';
import {unitySavedPass} from './unitySavedPass';
import {unitySavedKernel} from './unitySavedKernel';

const source = 'Unity live compiler';
const shaderSource = /\.(?:shader|compute|cginc|hlsl|hlslinc|hlsli|glslinc)$/i;
const previewAsset = /\.(?:mat|asset|fbx|obj|dae|unity)$/i;
const shaderAsset = /\.shader$/i;
const computeAsset = /\.compute$/i;
const savedAsset = /\.(?:shader|compute)$/i;
const savedInclude = /\.(?:cginc|hlsl|hlslinc|hlsli|glslinc)$/i;

function isProjectShaderSource(project: string, file: string) {
    const relative = path.relative(project, file);
    return Boolean(relative) && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

type MeshChoice = Extract<UnityLiveMeshSelection, {primitive: string}> |
    {assetPath: string; localId?: string; subMeshIndex?: number};
type LiveOperation = 'compile' | 'render' | 'renderMesh';

interface CompileSelection {
    uri?: vscode.Uri;
    passIndex?: number;
    keywords?: string[];
    materialAssetPath?: string;
    mesh?: MeshChoice;
    camera?: UnityLiveCamera;
    meshLabel?: string;
}

interface SceneSelection {
    uri?: vscode.Uri;
    cameraId?: string;
}

interface SavedCompile {
    uri: vscode.Uri;
    version: number;
    position?: vscode.Position;
    include?: {hash: string; owner: IncludeCompileOwner};
}

interface ComputeSelection {
    uri?: vscode.Uri;
    kernel?: string;
}

interface PreviewRecipe extends LivePreviewSource {
    uri: vscode.Uri;
    passIndex?: number;
    passName?: string;
    keywords?: string[];
    materialAssetPath?: string;
    mesh?: MeshChoice;
    camera?: UnityLiveCamera;
    meshLabel?: string;
    scene?: {camera: UnityLiveSceneCamera; sourceSha256: string};
}

export async function savedHash(file: string) {
    return createHash('sha256').update(await readFile(file)).digest('hex');
}

export async function liveShader(uri: vscode.Uri, extension = shaderAsset) {
    const project = await unityProjectForUri(uri);
    const assetPath = project && path.relative(project, uri.fsPath).split(path.sep).join('/');
    if (!project || !assetPath?.startsWith('Assets/') || !extension.test(assetPath))
        throw new Error('Open the Unity project that owns this shader under its Assets folder.');
    const doc = await vscode.workspace.openTextDocument(uri);
    if (doc.isDirty) throw new Error('Save the shader before requesting its data from Unity.');
    return {project, root: await realpath(project), assetPath, doc};
}

async function choosePreviewMesh(project: string): Promise<MeshChoice | undefined> {
    const choice = await vscode.window.showQuickPick(['Sphere', 'Cube', 'Quad', 'Mesh asset…'],
        {placeHolder: 'Select geometry for the Unity preview'});
    if (!choice) return;
    if (choice !== 'Mesh asset…') return {primitive: choice.toLowerCase() as 'sphere' | 'cube' | 'quad', subMeshIndex: 0};
    const selected = (await vscode.window.showOpenDialog({defaultUri: vscode.Uri.file(path.join(project, 'Assets')),
        canSelectMany: false, filters: {'Unity mesh assets': ['asset', 'fbx', 'obj', 'dae']}}))?.[0];
    if (!selected) return;
    const assetPath = path.relative(project, selected.fsPath).split(path.sep).join('/');
    if (selected.scheme !== 'file' || !isUnityLiveMeshPath(assetPath))
        throw new Error('Choose a mesh file under the Assets folder of this Unity project.');
    return {assetPath};
}

export function setupUnityLiveEditor(context: vscode.ExtensionContext, client: LanguageClient) {
    const diagnostics = vscode.languages.createDiagnosticCollection(source);
    const saveDiagnostics = vscode.languages.createDiagnosticCollection('Unity shader save compiler');
    const output = vscode.window.createOutputChannel('Unity Shader Live Testing');
    let active: AbortController | undefined;
    let projectFolder: string | undefined;
    let rendering: LivePreviewSource | undefined;
    let recipe: PreviewRecipe | undefined;
    let previewRevision = 0;
    let pending: PreviewRecipe | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const watchedAssets = new Map<string, vscode.FileSystemWatcher>();
    const savedCompiles = new Map<string, SavedCompile>();
    const savedResults = new Map<string, {project: string; trigger: vscode.Uri; grouped: Map<string, vscode.Diagnostic[]>}>();
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    let compilingSave: {request: SavedCompile; operation: AbortController; project?: string; target?: vscode.Uri} | undefined;

    function cancelRefresh() {
        pending = undefined;
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined;
    }

    const preview = unityShaderPreview(() => {
        previewRevision++;
        recipe = undefined;
        watchAssets();
        cancelRefresh();
        if (rendering) active?.abort();
    });

    const clear = () => {
        active?.abort();
        projectFolder = undefined;
        rendering = undefined;
        diagnostics.clear();
    };

    function compileOnSaveEnabled(uri: vscode.Uri) {
        return vscode.workspace.getConfiguration('unityShaderAda', uri).get<boolean>('compileOnSave', false);
    }

    function publishSavedResults() {
        const files = new Map<string, Map<string, vscode.Diagnostic>>();
        for (const {grouped} of savedResults.values()) for (const [uri, entries] of grouped) {
            const combined = files.get(uri) ?? new Map<string, vscode.Diagnostic>();
            for (const entry of entries) {
                const {range, severity, message} = entry;
                const key = JSON.stringify([range.start.line, range.start.character, range.end.line, range.end.character, severity, message]);
                combined.set(key, entry);
            }
            files.set(uri, combined);
        }
        saveDiagnostics.clear();
        saveDiagnostics.set([...files].map(([uri, entries]) => [vscode.Uri.parse(uri), [...entries.values()]]));
    }

    function invalidateSavedCompile(uri: vscode.Uri, includeDependents = false) {
        const key = uri.toString();
        const matches = (asset: string, project?: string) => asset === key || Boolean(
            includeDependents && project && !savedAsset.test(uri.fsPath) && isProjectShaderSource(project, uri.fsPath));
        if (compilingSave && (matches(compilingSave.request.uri.toString(), compilingSave.project) ||
            compilingSave.target?.toString() === key)) compilingSave.operation.abort();
        let removed = false;
        for (const [asset, result] of savedResults) if (matches(asset, result.project)) {
            savedResults.delete(asset);
            removed = true;
        }
        if (removed) publishSavedResults();
    }

    function clearSavedCompiles() {
        if (saveTimer !== undefined) clearTimeout(saveTimer);
        saveTimer = undefined;
        savedCompiles.clear();
        compilingSave?.operation.abort();
        savedResults.clear();
        saveDiagnostics.clear();
    }

    function savedDocumentCurrent({uri, version}: SavedCompile) {
        const doc = vscode.workspace.textDocuments.find(item => item.uri.toString() === uri.toString());
        return Boolean(doc && !doc.isDirty && doc.version === version && compileOnSaveEnabled(uri));
    }

    async function savedIncludeCurrent(request: SavedCompile, checkOwner = false) {
        if (!savedDocumentCurrent(request)) return false;
        if (!request.include) return true;
        const {hash, owner} = request.include;
        if (hash !== await savedHash(request.uri.fsPath) || !savedDocumentCurrent(request)) return false;
        if (checkOwner && owner.explicit) {
            const state = await client.sendRequest<VariantState>(variantRequests.state, {
                uri: request.uri.toString(), position: request.position ?? new vscode.Position(0, 0), version: request.version, passId: owner.id
            });
            if (state.pass?.id !== owner.id) return false;
        }
        return savedDocumentCurrent(request);
    }

    function savedIncludeFields(project: string, request?: SavedCompile) {
        if (!request?.include) return {};
        return {includeAssetPath: path.relative(project, request.uri.fsPath).split(path.sep).join('/'),
            includeSha256: request.include.hash};
    }

    function drainSavedCompiles() {
        if (saveTimer !== undefined || compilingSave || active) return;
        for (const [key, request] of savedCompiles) {
            savedCompiles.delete(key);
            if (savedDocumentCurrent(request)) {
                if (savedInclude.test(request.uri.fsPath)) void requestSavedInclude(request);
                else if (computeAsset.test(request.uri.fsPath)) void requestCompute({uri: request.uri}, request);
                else void requestPass('compile', {uri: request.uri}, undefined, false, request);
                break;
            }
        }
    }

    function queueSavedCompile(doc: vscode.TextDocument) {
        const {uri, version} = doc;
        if (uri.scheme !== 'file' || (!savedAsset.test(uri.fsPath) && !savedInclude.test(uri.fsPath)) || !compileOnSaveEnabled(uri)) return;
        if (compilingSave?.request.uri.toString() === uri.toString() &&
            compilingSave.request.version === version && !compilingSave.operation.signal.aborted) return;
        const position = vscode.window.visibleTextEditors.find(editor => editor.document === doc)?.selection.active;
        savedCompiles.set(uri.toString(), {uri, version, position});
        if (saveTimer !== undefined) clearTimeout(saveTimer);
        saveTimer = setTimeout(() => { saveTimer = undefined; drainSavedCompiles(); }, 200);
    }

    function storeSavedResult(uri: vscode.Uri, project: string, grouped: Map<string, vscode.Diagnostic[]>, trigger: vscode.Uri) {
        if (grouped.size) savedResults.set(uri.toString(), {project, grouped, trigger});
        else savedResults.delete(uri.toString());
        publishSavedResults();
    }

    function writeCompilerResult(result: UnityLiveResponse) {
        output.appendLine(result.assetPath);
        if (result.error) output.appendLine(result.error);
        for (const entry of result.diagnostics ?? [])
            output.appendLine(`${entry.severity}: ${entry.file}:${entry.line}: ${entry.message}`);
    }

    async function requestSavedInclude(request: SavedCompile) {
        const operation = new AbortController();
        const job = {request, operation, project: undefined as string | undefined};
        compilingSave = job;
        const cancel = new vscode.CancellationTokenSource();
        operation.signal.addEventListener('abort', () => cancel.cancel(), {once: true});
        try {
            job.project = await unityProjectForUri(request.uri);
            if (!job.project || operation.signal.aborted || !savedDocumentCurrent(request)) return;
            const hash = await savedHash(request.uri.fsPath);
            const owner = await client.sendRequest<IncludeCompileOwner | null>(variantRequests.includeCompileOwner, {
                uri: request.uri.toString(), version: request.version
            }, cancel.token);
            if (operation.signal.aborted || !savedDocumentCurrent(request)) return;
            if (!owner) {
                output.appendLine(`Save compilation skipped for ${request.uri.fsPath}. Select an unambiguous include Pass or Kernel.`);
                return;
            }
            const target = {...request, include: {hash, owner}};
            const uri = vscode.Uri.parse(owner.shaderUri);
            if (await unityProjectForUri(uri) !== job.project || !await savedIncludeCurrent(target) || operation.signal.aborted) return;
            if (owner.kernelName) await requestCompute({uri, kernel: owner.kernelName}, target);
            else await requestPass('compile', {uri, keywords: owner.keywords}, undefined, false, target);
        } catch (error) {
            if (!operation.signal.aborted) output.appendLine(error instanceof Error ? error.message : String(error));
        } finally {
            cancel.dispose();
            if (compilingSave === job) compilingSave = undefined;
            drainSavedCompiles();
        }
    }

    async function requestCompute(options: ComputeSelection = {}, request?: SavedCompile) {
        const editor = vscode.window.activeTextEditor;
        const uri = options.uri ?? editor?.document.uri;
        if (!uri || uri.scheme !== 'file' || !computeAsset.test(uri.fsPath)) {
            if (!request) void vscode.window.showWarningMessage('Open a saved .compute asset to compile a Unity Compute Kernel.');
            return;
        }
        const operation = new AbortController();
        const job = request && {request, operation, project: undefined as string | undefined, target: uri};
        if (job) compilingSave = job;
        else {
            savedCompiles.delete(uri.toString());
            invalidateSavedCompile(uri);
            clear();
            active = operation;
        }
        const {signal} = operation;
        try {
            const {project, root, assetPath, doc} = await liveShader(uri, computeAsset);
            if (signal.aborted) return;
            if (job) job.project = project;
            else projectFolder = project;
            const {version} = doc;
            const current = async (checkOwner = false) => (!request || await savedIncludeCurrent(request, checkOwner)) &&
                !signal.aborted && !doc.isDirty && doc.version === version;
            if (!await current()) return;
            const text = doc.getText();
            const position = request?.position ?? (editor?.document === doc ? editor.selection.active : undefined) ?? new vscode.Position(0, 0);
            const editorKernel = async () => {
                const state = await client.sendRequest<VariantState>(variantRequests.state, {
                    uri: uri.toString(), position, version
                });
                return state.pass?.kernelName === undefined ? undefined : unitySavedKernel(text, state.pass.kernelName);
            };
            const fixedKernel = options.kernel === undefined ? unitySavedKernel(text) : unitySavedKernel(text, options.kernel);
            const fromEditor = options.kernel === undefined && fixedKernel === undefined ? await editorKernel() : undefined;
            const kernel = fixedKernel ?? fromEditor ?? (request || options.kernel !== undefined ? undefined :
                await vscode.window.showQuickPick(computeKernelContexts(text).map(item => item.name),
                    {placeHolder: 'Select the Unity Compute Kernel to compile'}));
            if (!await current()) return;
            if (!kernel) {
                if (request) output.appendLine(`Save compilation skipped for ${assetPath}. Select an unambiguous Compute Kernel.`);
                else if (options.kernel !== undefined || !computeKernelContexts(text).length)
                    void vscode.window.showWarningMessage('This asset has no matching, unambiguous Compute Kernel.');
                return;
            }
            const sha = await savedHash(uri.fsPath);
            if (request?.include && sha !== request.include.owner.sourceSha256) return;
            const compile = () => requestUnityLive(root, {operation: 'compileCompute', assetPath, kernel, sourceSha256: sha,
                ...savedIncludeFields(project, request)},
                {signal, timeoutMs: 60000});
            const result = request ? await compile() : await withLiveProgress('Compile Compute Kernel in Unity', operation, undefined, compile);
            if (!await current() || result.sourceSha256 !== sha || sha !== await savedHash(uri.fsPath)) {
                if (await current() && result.error) writeCompilerResult(result);
                return;
            }
            const grouped = await compilerDiagnostics(result.diagnostics ?? [], root, source, true);
            if ((request && fromEditor && kernel !== await editorKernel()) || !await current(true)) return;
            if (request) storeSavedResult(uri, project, grouped, request.uri);
            else {
                diagnostics.clear();
                for (const [file, items] of grouped) diagnostics.set(vscode.Uri.parse(file), items);
            }
            writeCompilerResult(result);
            if (result.ok && result.compiled) {
                const message = `Unity compiled Compute Kernel ${kernel}.`;
                output.appendLine(message);
                if (!request) void vscode.window.showInformationMessage(message);
            } else if (!request) reportFailure(result.error || 'Unity could not compile the selected Compute Kernel.');
            return result;
        } catch (error) {
            if (signal.aborted) return;
            const message = (error as NodeJS.ErrnoException).code === 'ENOENT'
                ? 'Open this project in Unity with the updated UnityShaderAda Live Testing package installed.'
                : error instanceof Error ? error.message : String(error);
            output.appendLine(message);
            if (!request) reportFailure(message);
        } finally {
            if (compilingSave === job) compilingSave = undefined;
            if (active === operation) {
                active = undefined;
                refreshIfReady();
            }
            drainSavedCompiles();
        }
    }

    function autoRefreshEnabled(derived: PreviewRecipe) {
        return vscode.workspace.getConfiguration('unityShaderAda', derived.uri).get<boolean>('livePreview.autoRefresh', false);
    }

    async function changed(uri: vscode.Uri) {
        const isShaderSource = shaderSource.test(uri.fsPath);
        if (uri.scheme !== 'file' || (!isShaderSource && !previewAsset.test(uri.fsPath))) return;
        if (isShaderSource) invalidateSavedCompile(uri, true);
        const displayed = recipe;
        const revision = previewRevision;
        const inFlight = rendering;
        const request = active;
        const folder = projectFolder;
        const root = (displayed || inFlight) && await unityProjectForUri(uri);
        const change = {filePath: uri.fsPath, projectRoot: root};
        if (displayed && displayed === recipe && revision === previewRevision && shouldRefreshLivePreview(displayed, change)) {
            const status = isShaderSource ? 'Save the changed shader source to refresh the preview.' : 'A preview asset changed.';
            preview.invalidate(autoRefreshEnabled(displayed) ? status : undefined);
        }
        if (inFlight && inFlight === rendering && shouldRefreshLivePreview(inFlight, change)) clear();
        if (isShaderSource && !inFlight && !rendering && request === active && folder && folder === projectFolder &&
            isProjectShaderSource(folder, uri.fsPath)) clear();
    }

    function refreshIfReady() {
        if (!pending || timer !== undefined || active) return;
        const next = pending;
        pending = undefined;
        if (recipe !== next || !preview.open || !autoRefreshEnabled(next)) return;
        if (vscode.workspace.textDocuments.some(doc => doc.uri.toString() === next.uri.toString() && doc.isDirty)) return;
        if (next.scene) void requestScene({uri: next.uri}, next);
        else void requestPass(next.mesh ? 'renderMesh' : 'render', {uri: next.uri, keywords: next.keywords}, next);
    }

    async function saved(uri: vscode.Uri) {
        const next = recipe;
        if (!next || !preview.open || !autoRefreshEnabled(next) || uri.scheme !== 'file' ||
            (!shaderSource.test(uri.fsPath) && !previewAsset.test(uri.fsPath))) return;
        const projectRoot = await unityProjectForUri(uri);
        if (recipe !== next || !preview.open || !shouldRefreshLivePreview(next, {filePath: uri.fsPath, projectRoot})) return;
        cancelRefresh();
        pending = next;
        timer = setTimeout(() => { timer = undefined; refreshIfReady(); }, 200);
    }

    function watchAssets(...filenames: (string | undefined)[]) {
        const relevant = new Set(filenames.filter((file): file is string => Boolean(file)));
        for (const [file, watcher] of watchedAssets) {
            if (relevant.has(file)) continue;
            watcher.dispose();
            watchedAssets.delete(file);
        }
        for (const file of relevant) {
            if (watchedAssets.has(file)) continue;
            const pattern = new vscode.RelativePattern(vscode.Uri.file(path.dirname(file)), '*');
            const watcher = vscode.workspace.createFileSystemWatcher(pattern);
            watchedAssets.set(file, watcher);
            const update = (uri: vscode.Uri) => {
                if (watchedAssets.get(file) !== watcher || path.relative(file, uri.fsPath) !== '') return;
                void changed(uri).then(() => {
                    if (watchedAssets.get(file) === watcher) return saved(uri);
                }).catch(reportEventError);
            };
            watcher.onDidChange(update);
            watcher.onDidCreate(update);
            watcher.onDidDelete(update);
        }
    }

    function reportFailure(message: string, refresh?: PreviewRecipe) {
        if (refresh) {
            if (refresh === recipe) preview.invalidate(message);
        } else {
            void vscode.window.showWarningMessage(message);
        }
    }

    function withLiveProgress<T>(title: string, operation: AbortController, refresh: PreviewRecipe | undefined,
        task: () => Promise<T>) {
        return refresh ? task() : vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification, title, cancellable: true
        }, async (_, token) => {
            const cancel = token.onCancellationRequested(() => operation.abort());
            try {
                return await task();
            } finally {
                cancel.dispose();
            }
        });
    }

    async function requestPass(action: LiveOperation, options: CompileSelection = {}, refresh?: PreviewRecipe,
        useMaterialSelection = false, savedCompile?: SavedCompile) {
        const meshPreview = action === 'renderMesh';
        const verb = action === 'compile' ? 'compile' : 'preview';
        const editor = vscode.window.activeTextEditor;
        const uri = options.uri ?? editor?.document.uri;
        if (!uri || uri.scheme !== 'file' || !shaderAsset.test(uri.fsPath)) {
            if (!savedCompile)
                void vscode.window.showWarningMessage(`Open a saved Unity .shader asset to ${verb} ${meshPreview ? 'a mesh' : 'a pass'}.`);
            return;
        }

        const operation = new AbortController();
        const savedOperation = savedCompile ? {request: savedCompile, operation, project: undefined as string | undefined, target: uri} : undefined;
        if (savedOperation) {
            compilingSave = savedOperation;
        } else {
            if (action !== 'compile' && !refresh) cancelRefresh();
            if (action === 'compile') {
                savedCompiles.delete(uri.toString());
                invalidateSavedCompile(uri);
            }
            clear();
            active = operation;
        }
        const signal = operation.signal;
        const title = meshPreview ? 'Preview Shader on Mesh in Unity' : useMaterialSelection ? 'Preview Shader Pass with Unity Material'
            : action === 'render' ? 'Preview Shader Pass in Unity' : 'Compile Shader Pass in Unity';
        const requestOptions = {signal, timeoutMs: 60000};
        try {
            const {project, root, assetPath, doc} = await liveShader(uri);
            signal.throwIfAborted();
            if (savedOperation) {
                savedOperation.project = project;
                if (!await savedIncludeCurrent(savedOperation.request)) return;
            } else projectFolder = project;
            if (action !== 'compile') rendering = {shaderPath: uri.fsPath, projectRoot: project};
            const version = doc.version;
            const sha = await savedHash(uri.fsPath);
            if (savedCompile?.include && sha !== savedCompile.include.owner.sourceSha256) return;
            const position = savedCompile ? savedCompile.include ? undefined : savedCompile.position :
                editor?.document === doc ? editor.selection.active : undefined;
            let materialAssetPath = action === 'compile' ? undefined : refresh?.materialAssetPath ?? options.materialAssetPath;
            let materialSha256: string | undefined;
            let materialPath: string | undefined;
            let meshSource: {assetPath: string; sha256: string} | undefined;
            const checked = async (result: UnityLiveResponse) => {
                if (savedCompile && !await savedIncludeCurrent(savedCompile)) operation.abort();
                signal.throwIfAborted();
                if (doc.isDirty || doc.version !== version || sha !== await savedHash(uri.fsPath) ||
                    (result.sourceSha256 && result.sourceSha256 !== sha))
                    throw new Error('The shader source changed before Unity returned its result.');
                if (materialAssetPath && materialSha256 !== await unityLiveMaterialHash(root, materialAssetPath))
                    throw new Error('The Material changed before Unity returned its result.');
                if (meshSource && meshSource.sha256 !== await unityLiveMeshHash(root, meshSource.assetPath))
                    throw new Error('The Mesh changed before Unity returned its result.');
                signal.throwIfAborted();
            };
            const providedMesh = refresh?.mesh ?? options.mesh;
            const interactiveMesh = meshPreview && providedMesh === undefined;
            let chosenMesh: MeshChoice | undefined;
            if (meshPreview) {
                chosenMesh = providedMesh ?? await choosePreviewMesh(project);
                if (!chosenMesh) return;
            }
            if ((useMaterialSelection || interactiveMesh) && materialAssetPath === undefined) {
                const selected = await requestUnityLive(root, {operation: 'materials', assetPath, sourceSha256: sha}, requestOptions);
                await checked(selected);
                if (!selected.ok) throw new Error(selected.error || 'Unity could not read the selected Materials.');
                const candidates = new Map((selected.materials ?? []).filter(item => isUnityLiveMaterialPath(item.assetPath))
                    .map(item => [item.assetPath, {label: item.name || path.basename(item.assetPath), description: item.assetPath}]));
                if (!candidates.size && useMaterialSelection)
                    throw new Error('Select a saved Material under Assets that uses this Shader, or an object using that Material.');
                const choices: {label: string; description?: string}[] = [...candidates.values()];
                if (interactiveMesh) choices.unshift({label: 'Shader defaults'});
                const material = choices.length === 1 ? choices[0] : await vscode.window.showQuickPick(choices,
                    {placeHolder: 'Select material properties for the preview'});
                if (!material) return;
                materialAssetPath = material.description;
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
                if (savedCompile) {
                    if (!await savedIncludeCurrent(savedCompile, true) || signal.aborted) return;
                    storeSavedResult(uri, project, grouped, savedCompile.uri);
                } else {
                    diagnostics.clear();
                    for (const [file, items] of grouped) diagnostics.set(vscode.Uri.parse(file), items);
                }
                writeCompilerResult(result);
            };
            const send = async (settings: Omit<UnityLiveRequest, 'assetPath' | 'sourceSha256'>) => {
                const result = await requestUnityLive(root, {...settings, assetPath, sourceSha256: sha,
                    ...savedIncludeFields(project, savedCompile)}, requestOptions);
                await checked(result);
                return result;
            };
            const run = (settings: Omit<UnityLiveRequest, 'assetPath' | 'sourceSha256'>) =>
                savedCompile ? send(settings) : withLiveProgress(title, operation, refresh, () => send(settings));

            const show = (result: UnityLiveResponse, label: string, details: Pick<PreviewRecipe,
                'passIndex' | 'passName' | 'mesh' | 'meshPath' | 'camera' | 'keywords' | 'meshLabel'>, inputLabel?: string) => {
                if (!result.preview || (refresh && (!preview.open || recipe !== refresh))) return;
                const next: PreviewRecipe = {uri, shaderPath: uri.fsPath, projectRoot: project, materialPath,
                    materialAssetPath, ...details};
                recipe = refresh ? Object.assign(refresh, next) : next;
                watchAssets(materialPath, details.meshPath);
                previewRevision++;
                preview.show(assetPath, label, result.preview, result.keywords, !refresh, inputLabel, Boolean(details.mesh));
            };

            if (meshPreview && chosenMesh) {
                const camera = options.camera ?? refresh?.camera ?? defaultUnityLiveCamera;
                if (!isUnityLiveCamera(camera)) throw new Error('Enter whole-number camera angles and a field of view from 15° to 90°.');
                let mesh: UnityLiveMeshSelection;
                let meshPath: string | undefined;
                let label: string;
                if ('primitive' in chosenMesh) {
                    mesh = chosenMesh;
                    label = chosenMesh.primitive;
                } else {
                    const {assetPath: modelPath} = chosenMesh;
                    meshSource = {assetPath: modelPath, sha256: await unityLiveMeshHash(root, modelPath)};
                    meshPath = path.join(project, ...modelPath.split('/'));
                    if (rendering) rendering.meshPath = meshPath;
                    let {localId, subMeshIndex} = chosenMesh;
                    label = refresh?.meshLabel ?? options.meshLabel ?? path.basename(modelPath);
                    if (localId === undefined || subMeshIndex === undefined) {
                        const catalog = await run({operation: 'meshes', mesh: meshSource});
                        if (!catalog.ok) {
                            reportFailure(catalog.error || 'Unity could not inspect the Mesh asset.', refresh);
                            return catalog;
                        }
                        const objects = catalog.meshes ?? [];
                        if (!objects.length) throw new Error('The Unity asset has no previewable Mesh objects.');
                        let selected = localId === undefined ? undefined : objects.find(item => item.localId === localId);
                        if (localId !== undefined && !selected) throw new Error('The selected Mesh subasset is unavailable.');
                        if (!selected && objects.length === 1) selected = objects[0];
                        if (!selected && !interactiveMesh) selected = objects.find(item => item.isMain);
                        if (!selected) {
                            selected = await vscode.window.showQuickPick(objects.map(item => ({...item,
                                label: item.name, description: `${item.subMeshCount} submeshes`})),
                            {placeHolder: 'Choose a Mesh from the imported asset'});
                        }
                        if (!selected) return;
                        localId = selected.localId;
                        label = selected.name || label;
                        if (subMeshIndex === undefined && interactiveMesh && selected.subMeshCount > 1) {
                            const part = await vscode.window.showQuickPick(Array.from({length: selected.subMeshCount}, (_, index) =>
                                ({label: `Submesh ${index + 1}`, index})), {placeHolder: 'Choose a submesh to render'});
                            if (!part) return;
                            subMeshIndex = part.index;
                        }
                    }
                    mesh = {...meshSource, localId, subMeshIndex: subMeshIndex ?? 0};
                }
                const result = await run({operation: 'renderMesh', mesh, camera, materialAssetPath, materialSha256, keywords: options.keywords});
                await report(result);
                if (result.ok && result.compiled && result.mesh && 'subMeshIndex' in result.mesh && result.camera) {
                    const {camera, mesh: rendered} = result;
                    const inputLabel = (materialAssetPath ?? 'Shader defaults') +
                        ` · Camera ${camera.azimuth}° / ${camera.elevation}° · FOV ${camera.fieldOfView}°`;
                    show(result, `${label} · Submesh ${rendered.subMeshIndex + 1}`, {
                        mesh: rendered, meshPath, camera, keywords: options.keywords, meshLabel: label
                    }, inputLabel);
                } else {
                    reportFailure(result.error || 'Unity could not render the Mesh.', refresh);
                }
                return result;
            }

            const inspected = await run({operation: 'inspect'});
            const passes = inspected.passes ?? [];
            if (!inspected.ok || !passes.length) {
                await report(inspected);
                if (!savedCompile) reportFailure(inspected.error || 'Unity reported no available shader passes.', refresh);
                return inspected;
            }
            const choices = passes.map(pass => ({...pass, label: `${pass.index + 1}. ${pass.name || 'Unnamed Pass'}`}));
            const retainedName = refresh?.passName?.toUpperCase();
            const named = retainedName ? choices.filter(item => item.name.toUpperCase() === retainedName) : [];
            const variantAtCursor = () => position && client.sendRequest<VariantState>(variantRequests.state, {
                uri: uri.toString(), position, version
            });
            const savedVariant = savedCompile ? await variantAtCursor() : undefined;
            const selected = savedCompile ? unitySavedPass(choices, savedCompile.include?.owner.passName ?? savedVariant?.pass?.passName,
                Boolean(savedCompile.include)) :
                refresh ? (named.length === 1 ? named[0] : choices.find(item =>
                item.index === refresh.passIndex && item.name === refresh.passName)) : options.passIndex === undefined
                ? await vscode.window.showQuickPick(choices, {placeHolder: `Select the Unity Pass to ${verb}`})
                : choices.find(item => item.index === options.passIndex);
            if (!selected) {
                if (savedCompile) output.appendLine(`Save compilation skipped for ${assetPath}. Place the cursor in an unambiguously named Pass.`);
                if (refresh) reportFailure('The preview Pass changed. Select a Pass to preview again.', refresh);
                return;
            }
            await checked(inspected);

            let keywords = options.keywords;
            const passName = selected.name.toUpperCase();
            if (!materialAssetPath && keywords === undefined && position && passName &&
                passes.filter(pass => pass.name.toUpperCase() === passName).length === 1) {
                const variant = savedCompile ? savedVariant : await variantAtCursor();
                if (variant?.analyzing && variant.pass?.passName?.toUpperCase() === passName) {
                    keywords = [...selectedVariantMacros(variant.groups, variant.selections).keys()];
                }
            }

            const result = await run({operation: action, passIndex: selected.index, keywords, materialAssetPath, materialSha256});
            await report(result);
            if (result.ok && result.compiled) {
                const suffix = result.keywords?.length ? ' with ' + result.keywords.join(', ') : '';
                const message = (action === 'render' ? 'Unity rendered ' : 'Unity compiled ') + selected.label + suffix + '.';
                output.appendLine(message);
                if (!result.preview && !savedCompile) void vscode.window.showInformationMessage(message);
                else if (result.preview) show(result, selected.label, {passIndex: selected.index, passName: selected.name,
                    keywords: materialAssetPath ? keywords : result.keywords ?? keywords ?? []}, materialAssetPath);
            } else if (!savedCompile) {
                reportFailure(result.error || `Unity could not ${verb} the selected pass.`, refresh);
            }
            return result;
        } catch (error) {
            if (signal.aborted) return;
            const message = (error as NodeJS.ErrnoException).code === 'ENOENT'
                ? 'Open this project in Unity with the UnityShaderAda Live Testing package installed.'
                : error instanceof Error ? error.message : String(error);
            output.appendLine(message);
            if (!savedCompile) reportFailure(message, refresh);
        } finally {
            if (compilingSave === savedOperation) compilingSave = undefined;
            if (active === operation) {
                active = undefined;
                rendering = undefined;
                refreshIfReady();
            }
            drainSavedCompiles();
        }
    }

    async function requestScene(options: SceneSelection = {}, refresh?: PreviewRecipe) {
        const activeUri = vscode.window.activeTextEditor?.document.uri;
        const uri = options.uri ?? (/\.unity$/i.test(activeUri?.fsPath ?? '') ? activeUri
            : (await vscode.window.showOpenDialog({canSelectMany: false, filters: {'Unity Scenes': ['unity']}}))?.[0]);
        if (!uri) return;
        if (!refresh) cancelRefresh();
        clear();
        const operation = new AbortController();
        active = operation;
        const signal = operation.signal;
        const requestOptions = {signal, timeoutMs: 60000};
        try {
            const project = await unityProjectForUri(uri);
            const assetPath = project && path.relative(project, uri.fsPath).split(path.sep).join('/');
            if (!project || !isUnityLiveScenePath(assetPath)) throw new Error('Choose a saved .unity Scene under Assets in the Unity project.');
            const root = await realpath(project);
            const dirty = () => vscode.workspace.textDocuments.some(doc => doc.uri.toString() === uri.toString() && doc.isDirty);
            if (dirty()) throw new Error('Save the Scene before rendering its Camera.');
            const sha = await unityLiveSceneHash(root, assetPath);
            signal.throwIfAborted();
            projectFolder = project;
            rendering = {scenePath: uri.fsPath, projectRoot: project};

            const run = (request: 'sceneCameras' | 'renderScene', cameraId?: string) =>
                withLiveProgress('Preview Saved Unity Scene Camera', operation, refresh, async () => {
                    const result = await requestUnityLive(root, {assetPath, operation: request, sourceSha256: sha, cameraId}, requestOptions);
                    signal.throwIfAborted();
                    if (dirty() || sha !== await unityLiveSceneHash(root, assetPath))
                        throw new Error('The saved Scene changed before Unity returned its preview.');
                    signal.throwIfAborted();
                    return result;
                });
            const catalog = await run('sceneCameras');
            if (!catalog.ok) {
                reportFailure(catalog.error ?? 'Unity could not enumerate Cameras in this saved Scene.', refresh);
                return catalog;
            }
            const cameras = catalog.cameras ?? [];
            let chosen: UnityLiveSceneCamera | undefined;
            if (refresh?.scene) {
                chosen = matchSavedSceneCamera(cameras, refresh.scene.camera, refresh.scene.sourceSha256 === sha);
                if (!chosen) {
                    reportFailure('The saved Camera changed. Select a Camera to preview again.', refresh);
                    return;
                }
            } else if (options.cameraId !== undefined) {
                chosen = cameras.find(camera => camera.id === options.cameraId);
            } else if (cameras.length === 1) {
                chosen = cameras[0];
            } else if (cameras.length) {
                chosen = await vscode.window.showQuickPick(cameras.map(camera => ({
                    ...camera, label: camera.name, description: camera.hierarchyPath, detail: camera.id
                })), {placeHolder: 'Choose a Camera from the saved Scene'});
            } else {
                reportFailure('The saved Scene has no active Cameras.');
                return;
            }
            const cameraId = chosen?.id ?? options.cameraId;
            if (cameraId === undefined) return;
            signal.throwIfAborted();
            const result = await run('renderScene', cameraId);
            if (!result.ok || !result.preview) {
                reportFailure(result.error ?? 'Unity could not render the saved Scene Camera.', refresh);
                return result;
            }
            output.appendLine(assetPath + ' · ' + (chosen?.hierarchyPath ?? cameraId));
            if (!refresh || (recipe === refresh && preview.open)) {
                const scene = {camera: chosen ?? {id: cameraId, name: cameraId, hierarchyPath: cameraId}, sourceSha256: sha};
                const next: PreviewRecipe = {uri, scenePath: uri.fsPath, projectRoot: project, scene};
                recipe = refresh ? Object.assign(refresh, next) : next;
                watchAssets(uri.fsPath);
                previewRevision++;
                preview.show(assetPath, scene.camera.hierarchyPath, result.preview, [], !refresh, 'Saved Scene Camera');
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
            drainSavedCompiles();
        }
    }

    async function adjustMeshCamera(camera?: UnityLiveCamera) {
        const current = recipe;
        if (!current?.mesh || !preview.open) {
            void vscode.window.showInformationMessage('Open a Unity Mesh Preview to adjust its camera.');
            return;
        }
        if (camera === undefined) {
            const view = current.camera ?? defaultUnityLiveCamera;
            const parse = (input: string) => {
                const parts = input.trim().split(/[\s,]+/);
                const [azimuth, elevation, fieldOfView] = parts.map(Number);
                const value = {azimuth, elevation, fieldOfView};
                return parts.length === 3 && isUnityLiveCamera(value) ? value : undefined;
            };
            const input = await vscode.window.showInputBox({title: 'Adjust Unity Mesh Preview Camera',
                prompt: 'Enter azimuth, elevation and field of view in degrees',
                value: `${view.azimuth}, ${view.elevation}, ${view.fieldOfView}`,
                validateInput: value => parse(value) ? undefined : 'Use whole degrees in ranges −180 to 180, −85 to 85, and 15 to 90.'});
            if (input === undefined || current !== recipe) return;
            camera = parse(input);
        }
        if (!isUnityLiveCamera(camera)) return;
        return requestPass('renderMesh', {uri: current.uri, mesh: current.mesh, camera,
            keywords: current.keywords, materialAssetPath: current.materialAssetPath, meshLabel: current.meshLabel});
    }

    const reportEventError = (error: unknown) => output.appendLine(error instanceof Error ? error.message : String(error));
    context.subscriptions.push({dispose() { watchAssets(); cancelRefresh(); clear(); clearSavedCompiles(); }},
        diagnostics, saveDiagnostics, output, preview,
        vscode.workspace.onDidChangeTextDocument(event => {
            if (event.contentChanges.length) void changed(event.document.uri).catch(reportEventError);
        }),
        vscode.workspace.onDidSaveTextDocument(doc => {
            queueSavedCompile(doc);
            void saved(doc.uri).catch(reportEventError);
        }),
        vscode.workspace.onDidChangeConfiguration(event => {
            if (!event.affectsConfiguration('unityShaderAda.compileOnSave')) return;
            if (compilingSave && !compileOnSaveEnabled(compilingSave.request.uri)) compilingSave.operation.abort();
            let removed = false;
            for (const [key, result] of savedResults) if (!compileOnSaveEnabled(result.trigger)) {
                savedResults.delete(key);
                removed = true;
            }
            if (removed) publishSavedResults();
        }),
        vscode.commands.registerCommand('unityShaderAda.compileShaderPass', (options?: CompileSelection) => requestPass('compile', options)),
        vscode.commands.registerCommand('unityShaderAda.compileComputeKernel', (options?: ComputeSelection) => requestCompute(options)),
        vscode.commands.registerCommand('unityShaderAda.previewShaderPass', (options?: CompileSelection) => requestPass('render', options)),
        vscode.commands.registerCommand('unityShaderAda.previewShaderPassWithMaterial',
            (options?: CompileSelection) => requestPass('render', options, undefined, true)),
        vscode.commands.registerCommand('unityShaderAda.previewShaderMesh',
            (options?: CompileSelection) => requestPass('renderMesh', options)),
        vscode.commands.registerCommand('unityShaderAda.previewUnitySceneCamera',
            (options?: SceneSelection) => requestScene(options)),
        vscode.commands.registerCommand('unityShaderAda.adjustUnityMeshPreviewCamera', adjustMeshCamera)
    );
    return () => { clear(); clearSavedCompiles(); };
}
