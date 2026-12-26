import {constants} from 'node:fs';
import {access, realpath, stat} from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {RenderDocClient, RenderDocRemoteError} from './renderDocClient';
import {readCapture, readEventDetails, readShaderIndexProgress, readTexturePreview, renderDocPreviewMip, renderDocActionFilter, RenderDocAction,
    RenderDocActionPages, RenderDocCapture, RenderDocEventDetails, RenderDocFilterPages, RenderDocTexturePreview,
    RenderDocTextureSelection} from './renderDocFrame';
import {renderDocTextureView} from './renderDocTextureView';
import {renderDocVertexView, RenderDocVertexSelection} from './renderDocVertexView';
import {readVertexPage, RenderDocVertexPage} from './renderDocVertices';
import {readDebugTrace, RenderDocDebugRequest} from './renderDocDebug';
import {setupRenderDocDebug} from './renderDocDebugAdapter';
import {readPixel} from './renderDocPixel';

const eventsViewId = 'unityShaderAda.renderDocEvents';
const detailViewId = 'unityShaderAda.renderDocEventDetails';
const contextKey = 'unityShaderAda.renderDocCaptureOpen';
const filterContextKey = 'unityShaderAda.renderDocEventFilterActive';
const filterCommand = 'unityShaderAda.filterRenderDocEvents';
const shaderFilterCommand = 'unityShaderAda.filterRenderDocShaders';
const clearFilterCommand = 'unityShaderAda.clearRenderDocEventFilter';
const drawsFilterCommand = 'unityShaderAda.toggleRenderDocDrawFilter';
const inspectCommand = 'unityShaderAda.inspectRenderDocEvent';
const loadMoreCommand = 'unityShaderAda.loadRenderDocEvents';
const textureCommand = 'unityShaderAda.previewRenderDocTexture';
const verticesCommand = 'unityShaderAda.viewRenderDocVertices';
const pageSize = 150;
const vertexPageSize = 96;

interface FrameNode {
    id: string;
    label: string;
    description?: string;
    tooltip?: string;
    children?: FrameNode[];
    command?: vscode.Command;
}

class FrameTree implements vscode.TreeDataProvider<FrameNode>, vscode.Disposable {
    private roots: FrameNode[] = [];
    private readonly change = new vscode.EventEmitter<void>();
    readonly onDidChangeTreeData = this.change.event;

    set(nodes: FrameNode[]) {
        this.roots = nodes;
        this.change.fire();
    }

    getChildren(node?: FrameNode) { return node ? node.children ?? [] : this.roots; }

    getTreeItem(node: FrameNode) {
        const item = new vscode.TreeItem(node.label, node.children?.length
            ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
        item.id = node.id;
        item.description = node.description;
        item.tooltip = node.tooltip;
        item.command = node.command;
        return item;
    }

    dispose() { this.change.dispose(); }
}

interface CaptureSession {
    client: RenderDocClient;
    captureName: string;
    capture?: RenderDocCapture;
    pages?: RenderDocActionPages;
    filter?: RenderDocFilterPages;
    filterRequest: number;
    shaderIndexOffset: number;
    queue: Promise<unknown>;
    busy: boolean;
    selectedEvent?: number;
    selectedAction?: RenderDocAction;
    eventDetails?: RenderDocEventDetails;
    textureRequest: number;
    pixelRequest: number;
    texturePreview?: RenderDocTexturePreview;
    vertexRequest: number;
    vertexPage?: RenderDocVertexPage;
    debugPending?: boolean;
}

async function localFile(file: string, extension?: string) {
    if (!path.isAbsolute(file) || file.startsWith('\\\\') || file.startsWith('//'))
        throw new Error('Choose an absolute local file path.');
    const resolved = await realpath(file);
    if (resolved.startsWith('\\\\') || resolved.startsWith('//') || !(await stat(resolved)).isFile() ||
        extension && [file, resolved].some(name => path.extname(name).toLowerCase() !== extension))
        throw new Error('Choose a local ' + (extension ?? 'Python executable') + ' file.');
    return resolved;
}

function actionNodes(pages: Pick<RenderDocActionPages, 'rows' | 'nextOffset'>) {
    const roots: FrameNode[] = [];
    const nodes = new Map<number, FrameNode>();
    for (const row of pages.rows) {
        const label = row.name || 'Unnamed action';
        const node: FrameNode = {
            id: 'action:' + row.eventId, label, description: 'Event ' + row.eventId,
            tooltip: row.flags + '\n' + row.indexCount + ' indices · ' + row.instanceCount + ' instances',
            children: [], command: row.eventId > 0 ? {command: inspectCommand, title: 'Inspect RenderDoc Event', arguments: [row.eventId]} : undefined
        };
        nodes.set(row.eventId, node);
        if (row.parentEventId === null) roots.push(node);
        else nodes.get(row.parentEventId)!.children!.push(node);
    }
    if (pages.nextOffset !== null) roots.push({id: 'more', label: 'Load more events',
        command: {command: loadMoreCommand, title: 'Load more RenderDoc events'}});
    return roots;
}

function detailNodes(details: RenderDocEventDetails): FrameNode[] {
    const shaderStages = details.pipeline.stages.map(stage => ({id: 'stage:' + stage.stage,
        label: stage.stage, description: [stage.name, stage.entryPoint].filter(Boolean).join(' · '),
        tooltip: [stage.name, stage.entryPoint, stage.resourceId].filter(Boolean).join('\n')}));
    const textures = details.textures.map((texture, ordinal) => {
        const dimensions = `${texture.width} × ${texture.height}` + (texture.depth > 1 ? ` × ${texture.depth}` : '');
        const slot = texture.stage ? `${texture.stage} slot ${texture.slot}[${texture.arrayElement}]` : `Attachment ${texture.slot}`;
        return {id: 'texture:' + ordinal, label: texture.name || texture.resourceId,
            description: `${dimensions} · ${texture.format}`, tooltip: [texture.usage, slot, texture.resourceId,
                `${texture.mips} mip levels · ${texture.arraySize} array layers`].join('\n'),
            command: texture.depth === 1 ? {command: textureCommand, title: 'Preview RenderDoc Texture',
                arguments: [details.eventId, texture.resourceId]} : undefined};
    });
    const nodes: FrameNode[] = [
        {id: 'pipeline', label: details.pipeline.graphicsApi, description: details.pipeline.topology, children: shaderStages},
        {id: 'textures', label: 'Bound textures', description: textures.length + (details.truncated ? '+' : ''), children: textures}
    ];
    if (details.pipeline.stages.some(stage => stage.stage === 'Vertex')) {
        nodes.push({id: 'vertices', label: 'VSOut positions', command: {command: verticesCommand,
            title: 'View RenderDoc Vertex Output', arguments: [details.eventId]}});
    }
    return nodes;
}

export function setupRenderDocFrameView(context: vscode.ExtensionContext) {
    const events = new FrameTree();
    const details = new FrameTree();
    const eventsView = vscode.window.createTreeView(eventsViewId, {treeDataProvider: events, showCollapseAll: true});
    const detailView = vscode.window.createTreeView(detailViewId, {treeDataProvider: details});
    const textures = renderDocTextureView();
    const vertices = renderDocVertexView();
    const shaderDebug = setupRenderDocDebug(context);
    let current: CaptureSession | undefined;
    let openRequest = 0;

    function reset() {
        const session = current;
        current = undefined;
        events.set([]);
        details.set([]);
        eventsView.description = undefined;
        eventsView.message = undefined;
        detailView.description = undefined;
        detailView.message = undefined;
        textures.dispose();
        vertices.dispose();
        void vscode.commands.executeCommand('setContext', contextKey, false);
        void vscode.commands.executeCommand('setContext', filterContextKey, false);
        return session;
    }

    async function stop(session: CaptureSession | undefined) {
        if (!session) return;
        try {
            if (!session.busy) await session.client.request('shutdown', {});
        } catch {
            // Disposal also releases the process after a replay or transport failure.
        } finally {
            session.client.dispose();
        }
    }

    async function closeCapture() {
        openRequest++;
        await stop(reset());
    }

    async function queue<T>(session: CaptureSession, task: () => Promise<T>) {
        const pending = session.queue.then(async () => {
            if (session !== current) return;
            session.busy = true;
            try { return await task(); }
            finally { session.busy = false; }
        });
        session.queue = pending.catch(() => undefined);
        return pending;
    }

    function failed(session: CaptureSession | undefined, error: unknown) {
        if (session && current !== session) return;
        if (session && (!session.capture || !(error instanceof RenderDocRemoteError) || error.code === 'replay_device_lost'))
            reset()?.client.dispose();
        const message = error instanceof Error ? error.message : String(error);
        void vscode.window.showWarningMessage('RenderDoc: ' + message);
    }

    function updateEvents(session: CaptureSession) {
        const pages = session.filter ?? session.pages;
        if (!pages) return;
        events.set(actionNodes(pages));
        if (!session.capture) return;
        const matches = session.filter?.matchCount;
        eventsView.description = session.captureName + ' · ' + session.capture.graphicsApi +
            (matches === undefined ? '' : ` · ${matches} ${matches === 1 ? 'match' : 'matches'}`);
        eventsView.message = matches === 0 ? 'No matching events.' :
            session.capture.actionCount === 0 ? 'This capture has no actions.' : undefined;
    }

    async function readPage(session: CaptureSession, signal?: AbortSignal) {
        const pages = session.pages!;
        const offset = pages.nextOffset;
        if (offset === null) return;
        const response = await session.client.request('actions', {offset, limit: pageSize}, signal);
        if (session !== current) return;
        const page = pages.append(response, pageSize);
        updateEvents(session);
        return page;
    }

    async function readFilteredPage(session: CaptureSession, pages: RenderDocFilterPages, requested: number) {
        const offset = pages.nextOffset;
        if (offset === null || session.filterRequest !== requested) return;
        const response = await session.client.request('filterActions', {...pages.filter, offset, limit: pageSize});
        if (current !== session || session.filterRequest !== requested) return;
        const page = pages.append(response, pageSize);
        session.filter = pages;
        updateEvents(session);
        void vscode.commands.executeCommand('setContext', filterContextKey, true);
        return page;
    }

    function clearFilter() {
        const session = current;
        if (!session?.capture) return false;
        session.filterRequest++;
        session.filter = undefined;
        updateEvents(session);
        void vscode.commands.executeCommand('setContext', filterContextKey, false);
        return true;
    }

    async function indexShaders(session: CaptureSession, total: number, requested: number) {
        if (session.shaderIndexOffset === total) return true;
        return vscode.window.withProgress({location: vscode.ProgressLocation.Notification,
            title: 'Indexing bound RenderDoc shaders', cancellable: true}, async (progress, token) => {
            const active = () => current === session && session.filterRequest === requested && !token.isCancellationRequested;
            while (active() && session.shaderIndexOffset < total) {
                const indexed = await queue(session, async () => {
                    if (!active()) return;
                    const previous = session.shaderIndexOffset;
                    if (previous === total) return {indexed: total, increment: 0};
                    const data = await session.client.request('indexActionShaders', {});
                    const offset = readShaderIndexProgress(data, total, previous);
                    session.shaderIndexOffset = offset;
                    return {indexed: offset, increment: 100 * (offset - previous) / total};
                });
                if (!indexed) break;
                progress.report({increment: indexed.increment, message: `${indexed.indexed} / ${total} events`});
            }
            return active() && session.shaderIndexOffset === total;
        });
    }

    async function filterShaders(selection?: unknown) {
        const session = current;
        if (!session?.capture) return;
        const shaderQuery = selection === undefined ? await vscode.window.showInputBox({
            title: 'Filter RenderDoc by Bound Shader',
            prompt: 'Enter a captured shader name, entry point, or exact resource ID',
            value: session.filter?.filter.shaderQuery ?? '',
            validateInput(value) {
                try { renderDocActionFilter({query: '', drawsOnly: false, shaderQuery: value}); }
                catch { return 'Enter up to 256 characters without control characters.'; }
                return undefined;
            }
        }) : selection;
        if (typeof shaderQuery !== 'string' || session !== current) return;
        return filterEvents({query: session.filter?.filter.query ?? '',
            drawsOnly: session.filter?.filter.drawsOnly ?? false, shaderQuery});
    }

    async function filterEvents(selection?: unknown) {
        const session = current;
        if (!session?.capture) return;
        if (selection === undefined) {
            const query = await vscode.window.showInputBox({
                title: 'Filter RenderDoc Events',
                prompt: 'Search action names or enter an exact event ID',
                value: session.filter?.filter.query ?? '',
                validateInput(value) {
                    try { renderDocActionFilter({query: value, drawsOnly: false, shaderQuery: ''}); }
                    catch { return 'Enter up to 256 characters without control characters.'; }
                    return undefined;
                }
            });
            if (query === undefined || session !== current) return;
            selection = {query, drawsOnly: session.filter?.filter.drawsOnly ?? false,
                shaderQuery: session.filter?.filter.shaderQuery ?? ''};
        }
        if (!selection || typeof selection !== 'object' || !('query' in selection) || !('drawsOnly' in selection) ||
            typeof selection.query !== 'string' || typeof selection.drawsOnly !== 'boolean') return;
        let filter: ReturnType<typeof renderDocActionFilter>;
        const shaderQuery = 'shaderQuery' in selection && selection.shaderQuery !== undefined ? selection.shaderQuery : '';
        if (typeof shaderQuery !== 'string') return;
        try { filter = renderDocActionFilter({query: selection.query, drawsOnly: selection.drawsOnly, shaderQuery}); }
        catch { return; }
        if (!filter.query && !filter.drawsOnly && !filter.shaderQuery) {
            clearFilter();
            return;
        }
        const requested = ++session.filterRequest;
        try {
            const count = session.capture.actionCount;
            if (filter.shaderQuery && !await indexShaders(session, count, requested)) return;
            const pages = new RenderDocFilterPages(count, filter);
            return await queue(session, () => readFilteredPage(session, pages, requested));
        } catch (error) {
            if (session.filterRequest === requested) failed(session, error);
        }
    }

    async function openCapture(uri?: vscode.Uri) {
        if (!vscode.workspace.isTrusted) {
            void vscode.window.showWarningMessage('Trust the workspace to start local RenderDoc replay.');
            return;
        }
        const asset = uri ?? (await vscode.window.showOpenDialog({
            canSelectFiles: true, canSelectMany: false, filters: {'RenderDoc captures': ['rdc']}
        }))?.[0];
        if (!asset) return;
        const requested = ++openRequest;
        let session: CaptureSession | undefined;
        try {
            if (asset.scheme !== 'file' || asset.authority) throw new Error('Choose a local .rdc capture.');
            const file = await localFile(asset.fsPath, '.rdc');
            const setting = vscode.workspace.getConfiguration('unityShaderAda').inspect<string>('renderDoc.pythonExecutable')?.globalValue;
            if (!setting) throw new Error('Set UnityShaderAda RenderDoc Python Executable in your user settings.');
            const python = await localFile(setting, process.platform === 'win32' ? '.exe' : undefined);
            await access(python, constants.X_OK);
            const script = context.asAbsolutePath(path.join('tools', 'renderdoc', 'replay.py'));
            const capture = await vscode.window.withProgress({
                title: 'Open RenderDoc Capture', location: vscode.ProgressLocation.Notification, cancellable: true
            }, async (_, token) => {
                if (requested !== openRequest) return;
                await stop(reset());
                if (token.isCancellationRequested || requested !== openRequest) return;
                const client = new RenderDocClient(python, ['-B', script], {cwd: path.dirname(script), timeoutMs: 60_000});
                const next: CaptureSession = {client, captureName: path.basename(file), queue: Promise.resolve(), busy: false,
                    filterRequest: 0, shaderIndexOffset: 0, textureRequest: 0, pixelRequest: 0, vertexRequest: 0};
                current = session = next;
                const cancellation = new AbortController();
                const listener = token.onCancellationRequested(() => cancellation.abort());
                try {
                    return await queue(next, async () => {
                        const opened = readCapture(await client.request('open', {path: file}, cancellation.signal));
                        if (current !== next) return;
                        next.pages = new RenderDocActionPages(opened.actionCount);
                        await readPage(next, cancellation.signal);
                        if (current !== next) return;
                        next.capture = opened;
                        updateEvents(next);
                        if (opened.actionCount) detailView.message = 'Select a render event to inspect its pipeline and textures.';
                        await vscode.commands.executeCommand('setContext', contextKey, true);
                        if (current === next) void vscode.commands.executeCommand(eventsViewId + '.focus');
                        return opened;
                    });
                } catch (error) {
                    if (!cancellation.signal.aborted) throw error;
                    if (current === next) await closeCapture();
                } finally {
                    listener.dispose();
                }
            });
            return capture;
        } catch (error) {
            if (requested === openRequest) failed(session, error);
        }
    }

    async function inspectEvent(eventId: number) {
        const session = current;
        if (!session?.capture || !Number.isSafeInteger(eventId) || eventId < 1) return;
        const action = (session.filter ?? session.pages)?.rows.find(row => row.eventId === eventId);
        if (!action) return;
        if (session.selectedEvent !== eventId) {
            session.eventDetails = undefined;
            session.textureRequest++;
            session.vertexRequest++;
            session.texturePreview = undefined;
            session.vertexPage = undefined;
            textures.dispose();
            vertices.dispose();
            details.set([]);
            detailView.description = 'Event ' + eventId;
            detailView.message = 'Reading event details…';
        }
        session.selectedEvent = eventId;
        session.selectedAction = action;
        try {
            return await queue(session, async () => {
                if (session.selectedEvent !== eventId) return;
                const result = readEventDetails(await session.client.request('inspect', {eventId}), eventId);
                if (current !== session || session.selectedEvent !== eventId) return;
                if (result.pipeline.graphicsApi !== session.capture!.graphicsApi) throw new Error('The replay graphics API changed.');
                detailView.description = 'Event ' + eventId;
                detailView.message = undefined;
                session.eventDetails = result;
                details.set(detailNodes(result));
                return result;
            });
        } catch (error) {
            if (current === session && session.selectedEvent === eventId) detailView.message = 'Event details unavailable.';
            failed(session, error);
        }
    }

    async function previewTexture(eventId: number, resourceId: string, selection: RenderDocTextureSelection = {}) {
        const session = current;
        if (!session || session.selectedEvent !== eventId || session.eventDetails?.eventId !== eventId) return;
        const texture = session.eventDetails.textures.find(binding => binding.resourceId === resourceId);
        if (!texture || texture.depth !== 1) return;
        if ((selection.mip !== undefined && (!Number.isSafeInteger(selection.mip) || selection.mip < 0 ||
            selection.mip >= texture.mips || selection.mip >= 32 || !renderDocPreviewMip(texture, selection.mip))) ||
            (selection.slice !== undefined && (!Number.isSafeInteger(selection.slice) || selection.slice < 0 || selection.slice >= texture.arraySize))) return;
        const requested = ++session.textureRequest;
        try {
            return await queue(session, async () => {
                if (session.textureRequest !== requested || session.selectedEvent !== eventId) return;
                const result = readTexturePreview(await session.client.request('texture', {eventId, resourceId,
                    mip: selection.mip, slice: selection.slice}), eventId, texture, selection);
                if (current !== session || session.textureRequest !== requested || session.selectedEvent !== eventId) return;
                session.texturePreview = result;
                textures.show(texture, result, {
                    select(change) { void previewTexture(eventId, resourceId, change); },
                    debug(x, y) { void debugPixel(eventId, x, y); },
                    sample(x, y, sample) { return samplePixel(eventId, x, y, sample); },
                    close() { session.textureRequest++; session.texturePreview = undefined; }
                });
                return result;
            });
        } catch (error) {
            if (session.textureRequest === requested) failed(session, error);
        }
    }

    async function samplePixel(eventId: number, x: number, y: number, sample = 0) {
        const session = current;
        const preview = session?.texturePreview;
        if (!session || session.selectedEvent !== eventId || preview?.eventId !== eventId ||
            ![x, y, sample].every(value => Number.isSafeInteger(value) && value >= 0) ||
            x >= preview.width || y >= preview.height || sample > 63) return;
        const {resourceId, mip, slice} = preview;
        const texture = session.eventDetails?.textures.find(binding => binding.resourceId === resourceId);
        if (!texture) return;
        const requested = ++session.pixelRequest;
        const isCurrent = () => current === session && session.texturePreview === preview && session.pixelRequest === requested;
        const request = {eventId, resourceId, mip, slice, x, y, sample};
        try {
            return await queue(session, async () => {
                if (!isCurrent()) return;
                const pixel = readPixel(await session.client.request('pixel', request), request, preview);
                if (!isCurrent()) return;
                if (pixel.format !== texture.format) throw new Error('The RenderDoc pixel format changed.');
                return pixel;
            });
        } catch (error) {
            if (isCurrent()) failed(session, error);
        }
    }

    async function viewVertices(eventId: number, selection: RenderDocVertexSelection = {}) {
        const session = current;
        if (!session || session.selectedEvent !== eventId || session.eventDetails?.eventId !== eventId ||
            !session.eventDetails.pipeline.stages.some(stage => stage.stage === 'Vertex')) return;
        if (!selection || typeof selection !== 'object') return;
        const {instance = 0, view = 0, offset = 0} = selection;
        const instances = session.selectedAction?.instanceCount ?? 0;
        if (![instance, view, offset].every(value => Number.isSafeInteger(value) && value >= 0 && value <= 0xffffffff) ||
            instance >= instances) return;
        const requested = ++session.vertexRequest;
        const isCurrent = () => current === session && session.selectedEvent === eventId && session.vertexRequest === requested;
        const request = {eventId, instance, view, offset, limit: vertexPageSize};
        try {
            return await queue(session, async () => {
                if (!isCurrent()) return;
                const result = readVertexPage(await session.client.request('vertices', request), request);
                if (!isCurrent()) return;
                session.vertexPage = result;
                vertices.show(result, vertexPageSize, instances, change => { void viewVertices(eventId, change); },
                    element => { void debugVertex(eventId, element); },
                    () => { session.vertexRequest++; session.vertexPage = undefined; });
                return result;
            });
        } catch (error) {
            if (isCurrent()) failed(session, error);
        }
    }

    async function launchDebug(session: CaptureSession, request: RenderDocDebugRequest, matchesView: () => boolean) {
        if (session.debugPending) return false;
        const isCurrent = () => session === current && session.selectedEvent === request.eventId && matchesView();
        session.debugPending = true;
        try {
            const trace = await queue(session, async () => {
                if (!isCurrent()) return;
                return readDebugTrace(await session.client.request('debug', request), request);
            });
            return trace && isCurrent() ? await shaderDebug.start(trace) : false;
        } catch (error) {
            if (isCurrent()) failed(session, error);
            return false;
        } finally {
            session.debugPending = false;
        }
    }

    async function debugVertex(eventId: number, element: number) {
        const session = current;
        const page = session?.vertexPage;
        if (!session || session.selectedEvent !== eventId || page?.eventId !== eventId ||
            !Number.isSafeInteger(element) || !page.rows.some(row => row.element === element)) return false;
        const {instance, view} = page;
        return launchDebug(session, {eventId, stage: 'vertex', selection: {element, instance, view}},
            () => session.vertexPage === page);
    }

    async function debugPixel(eventId: number, x: number, y: number) {
        const session = current;
        const preview = session?.texturePreview;
        if (!session || session.selectedEvent !== eventId || preview?.eventId !== eventId || !preview.outputAttachment ||
            !Number.isSafeInteger(x) || !Number.isSafeInteger(y) || x < 0 || y < 0 ||
            x >= preview.width || y >= preview.height) return false;
        const {resourceId, mip, slice} = preview;
        return launchDebug(session, {eventId, stage: 'pixel', selection: {resourceId, mip, slice, x, y}},
            () => session.texturePreview === preview);
    }

    context.subscriptions.push(events, details, eventsView, detailView, textures, vertices, {dispose() { current?.client.dispose(); }},
        vscode.commands.registerCommand('unityShaderAda.openRenderDocCapture', openCapture),
        vscode.commands.registerCommand('unityShaderAda.closeRenderDocCapture', closeCapture),
        vscode.commands.registerCommand(filterCommand, filterEvents),
        vscode.commands.registerCommand(shaderFilterCommand, filterShaders),
        vscode.commands.registerCommand(clearFilterCommand, clearFilter),
        vscode.commands.registerCommand(drawsFilterCommand, () => filterEvents({
            query: current?.filter?.filter.query ?? '', drawsOnly: !current?.filter?.filter.drawsOnly,
            shaderQuery: current?.filter?.filter.shaderQuery ?? ''
        })),
        vscode.commands.registerCommand(inspectCommand, inspectEvent),
        vscode.commands.registerCommand(textureCommand, previewTexture),
        vscode.commands.registerCommand('unityShaderAda.sampleRenderDocPixel', samplePixel),
        vscode.commands.registerCommand(verticesCommand, viewVertices),
        vscode.commands.registerCommand('unityShaderAda.debugRenderDocVertex', debugVertex),
        vscode.commands.registerCommand('unityShaderAda.debugRenderDocPixel', debugPixel),
        vscode.commands.registerCommand(loadMoreCommand, async () => {
            const session = current;
            if (!session?.capture) return;
            const active = session.filter;
            const requested = session.filterRequest;
            try {
                return await queue(session, () => {
                    if (session.filter !== active || session.filterRequest !== requested) return Promise.resolve(undefined);
                    return active ? readFilteredPage(session, active, requested) : readPage(session);
                });
            } catch (error) {
                if (session.filterRequest === requested) failed(session, error);
            }
        })
    );
}
