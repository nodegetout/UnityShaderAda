import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
    createConnection, ProposedFeatures, TextDocuments, TextDocumentSyncKind,
    Location, Range, CompletionItemKind, DiagnosticSeverity,
    DocumentDiagnosticReportKind, CancellationToken
} from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { programCompletion } from './programCompletion';
import { inCommentOrString, shaderKeywords } from './shaderCompletion';
import { createHdrpDeprecationNotifier, hdrpDeprecatedNotification } from './hdrpNotice';
import { shaderOutline } from './outline';
import { macEditorIncludes, windowsEditorIncludes } from './hub';
import { readPipelineContext } from './pipeline';
import { shaderEntries } from './entries';
import { compatibilityIssues } from './compatibility';
import { readEditorVersion } from './editor';
import { completeInclude } from './includeCompletion';
import { resolveInclude } from './includes';
import { regions, visibleSegments, functionOffset, withoutComments, Segment } from './shader';

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);
const warnAboutHdrp = createHdrpDeprecationNotifier(projectRoot => {
    void connection.sendNotification(hdrpDeprecatedNotification, {projectRoot});
});
function isShaderLab(doc: TextDocument): boolean {
    return doc.languageId === 'shaderlab' || doc.languageId === 'UnityShader';
}
const includes = /^\s*#\s*include(?:_with_pragmas)?\s*["<]([^">\r\n]+)[">]/gm;

let workspaceRoots: string[] = [];
connection.onInitialize(params => {
    const folders = params.workspaceFolders?.map(folder => folder.uri) ?? (params.rootUri ? [params.rootUri] : []);
    workspaceRoots = folders.filter(uri => uri.startsWith('file:')).map(uri => fileURLToPath(uri));
    return {
        capabilities: {
            textDocumentSync: TextDocumentSyncKind.Incremental,
            definitionProvider: true, documentSymbolProvider: true, foldingRangeProvider: true,
            completionProvider: { triggerCharacters: ['"', '/', '\\'] }, hoverProvider: true,
            diagnosticProvider: { interFileDependencies: true, workspaceDiagnostics: false }
        }
    };
});

async function environment(doc: TextDocument) {
    const directory = path.dirname(fileURLToPath(doc.uri));
    let root = directory;
    let version: string | undefined;
    while (true) {
        version = await readEditorVersion(root);
        if (version || path.dirname(root) === root) break;
        root = path.dirname(root);
    }
    // External includes opened by F12 may live outside the project's ancestor tree.
    if (!version && workspaceRoots.length === 1) {
        const workspaceVersion = await readEditorVersion(workspaceRoots[0]);
        if (workspaceVersion) {
            root = workspaceRoots[0];
            version = workspaceVersion;
        }
    }
    const configured = await connection.workspace.getConfiguration({
        scopeUri: doc.uri, section: 'unityShaderAda.editorIncludes'
    });
    let editorIncludes: string | undefined = configured || undefined;
    if (!editorIncludes && version) {
        if (process.platform === 'darwin') editorIncludes = await macEditorIncludes(version);
        if (process.platform === 'win32') editorIncludes = await windowsEditorIncludes(version);
    }
    return {root: version ? root : directory, version, editorIncludes};
}

async function loadDocument(file: string) {
    const uri = pathToFileURL(file).href;
    const open = documents.get(uri);
    if (open) return open;
    try { return TextDocument.create(uri, 'hlsl', 0, await readFile(file, 'utf8')); }
    catch { return undefined; }
}

function at(doc: TextDocument, offset: number, length: number) {
    return Location.create(doc.uri, Range.create(doc.positionAt(offset), doc.positionAt(offset + length)));
}

async function target(doc: TextDocument, offset: number, token: CancellationToken) {
    const source = doc.getText();
    const isShader = isShaderLab(doc);
    const segments = visibleSegments(source, offset, isShader);
    if (!segments.length) return;
    const env = await environment(doc);
    const resolve = (file: TextDocument, spec: string) =>
        resolveInclude(spec, fileURLToPath(file.uri), env.root, env.editorIncludes);

    for (const inc of segments[0].text.matchAll(includes)) {
        const start = segments[0].offset + inc.index! + inc[0].lastIndexOf(inc[1]);
        if (offset >= start && offset <= start + inc[1].length) {
            const file = await resolve(doc, inc[1]);
            return file ? Location.create(pathToFileURL(file).href, Range.create(0,0,0,0)) : undefined;
        }
    }
    let start = offset, end = offset;
    while (start > 0 && /\w/.test(source[start - 1])) start--;
    while (end < source.length && /\w/.test(source[end])) end++;
    const name = source.slice(start, end);
    if (!name || !segments[0].text.slice(start - segments[0].offset, end - segments[0].offset).trim()) return;
    return (await findFunction(doc, segments, name, resolve, token)).location;
}

type Resolve = (document: TextDocument, specifier: string) => Promise<string | undefined>;

async function findFunction(document: TextDocument, segments: Segment[], name: string, resolve: Resolve,
    token: CancellationToken): Promise<{ location?: Location; incomplete: boolean }> {
    const visited = new Set([document.uri]);
    let incomplete = false;

    async function find(file: TextDocument, visible: Segment[]): Promise<Location | undefined> {
        if (token.isCancellationRequested) return;
        for (const segment of visible) {
            const pos = functionOffset(segment, name);
            if (pos !== undefined) return at(file, pos, name.length);
        }
        for (const segment of visible) {
            // The static resolver cannot evaluate a filename supplied by a macro.
            if (/^[ \t]*#\s*include(?:_with_pragmas)?\b[ \t]*(?![ \t]*["<])[A-Za-z_]/m.test(segment.text))
                incomplete = true;
            for (const inc of segment.text.matchAll(includes)) {
                if (token.isCancellationRequested) return;
                const resolved = await resolve(file, inc[1]);
                if (!resolved) {
                    incomplete = true;
                    continue;
                }
                const uri = pathToFileURL(resolved).href;
                if (visited.has(uri)) continue;
                visited.add(uri);
                const dep = await loadDocument(resolved);
                if (!dep) {
                    incomplete = true;
                    continue;
                }
                const location = await find(dep, visibleSegments(dep.getText(), 0, false));
                if (location) return location;
            }
        }
    }

    const location = await find(document, segments);
    return {location, incomplete};
}

connection.onDefinition(async (request, token) => {
    const doc = documents.get(request.textDocument.uri);
    return doc && target(doc, doc.offsetAt(request.position), token);
});
connection.onHover(async (request, token) => {
    const doc = documents.get(request.textDocument.uri);
    if (!doc) return;
    const lineText = doc.getText(Range.create(request.position.line, 0, request.position.line + 1, 0));
    const header = /^\s*Shader\s+"[^"]+"/.exec(lineText);
    if (isShaderLab(doc) && header && request.position.character < header[0].length) {
        const env = await environment(doc);
        if (env.version) {
            const pipeline = await readPipelineContext(env.root, env.editorIncludes);
            return {contents: {kind: 'plaintext', value: 'Unity ' + env.version + '\n' + pipeline}};
        }
    }
    const result = await target(doc, doc.offsetAt(request.position), token);
    if (!result) return;
    const file = await loadDocument(fileURLToPath(result.uri));
    if (!file) return;
    const line = result.range.start.line;
    const text = file.getText(Range.create(line, 0, line + 1, 0)).trim();
    return {contents: {language: 'hlsl', value: text}};
});
connection.onDocumentSymbol(request => {
    const doc = documents.get(request.textDocument.uri);
    if (!doc || !isShaderLab(doc)) return [];
    return shaderOutline(doc);
});
connection.onFoldingRanges(request => {
    const doc = documents.get(request.textDocument.uri);
    if (!doc || !isShaderLab(doc)) return [];
    return regions(doc.getText()).map(block => ({
        startLine: doc.positionAt(block.start).line, endLine: doc.positionAt(block.end).line
    })).filter(range => range.endLine > range.startLine);
});
connection.onCompletion(async request => {
    const doc = documents.get(request.textDocument.uri);
    if (!doc) return [];
    const offset = doc.offsetAt(request.position);
    const source = doc.getText();
    const embedded = visibleSegments(source, Math.min(offset, source.length - 1), isShaderLab(doc));
    const active = embedded[0];
    if (active && doc.uri.startsWith('file:')) {
        const lineStart = doc.offsetAt({ line: request.position.line, character: 0 });
        const leading = active.text.slice(Math.max(lineStart - active.offset, 0), offset - active.offset);
        const include = /^[ \t]*#[ \t]*include(?:_with_pragmas)?[ \t]*"[^"\r\n]*$/.exec(leading);
        if (include) {
            const openingQuote = leading.indexOf('"');
            const prefix = source.slice(Math.max(lineStart, active.offset) + openingQuote + 1, offset);
            const start = offset - prefix.length + Math.max(prefix.lastIndexOf('/'), prefix.lastIndexOf('\\')) + 1;
            const remaining = /^[^"\\/\r\n]*/.exec(source.slice(offset))?.[0] ?? '';
            const end = offset + remaining.length;
            const env = await environment(doc);
            const candidates = await completeInclude(prefix, fileURLToPath(doc.uri), env.root, env.editorIncludes);
            return candidates.map(label => {
                const directory = label.endsWith('/');
                const existingSeparator = directory && /[\\/]/.test(source.charAt(end));
                return {
                    label, kind: directory ? CompletionItemKind.Folder : CompletionItemKind.File,
                    textEdit: { range: Range.create(doc.positionAt(start), doc.positionAt(end + Number(existingSeparator))),
                        newText: label },
                    ...(directory ? { command: { title: 'Complete include path', command: 'editor.action.triggerSuggest' } } : {})
                };
            });
        }
    }
    if (inCommentOrString(source.slice(0, offset))) return [];
    const {items, useLanguageKeywords} = programCompletion(source, embedded, offset);
    const kinds = {
        variable: CompletionItemKind.Variable,
        parameter: CompletionItemKind.Variable,
        function: CompletionItemKind.Function,
        type: CompletionItemKind.Struct,
        macro: CompletionItemKind.Constant,
        keyword: CompletionItemKind.Keyword
    };
    const completions = items.map(({name, kind, detail}) => ({label: name, kind: kinds[kind], detail}));
    if (!useLanguageKeywords) return completions;
    const words = isShaderLab(doc) ? shaderKeywords(source, offset)
        : ['float', 'float2', 'float3', 'float4', 'half', 'SV_POSITION', 'SV_Target'];
    const known = new Set(items.map(item => item.name));
    return [
        ...completions,
        ...words.filter(label => !known.has(label)).map(label => ({label, kind: CompletionItemKind.Keyword}))
    ];
});
connection.languages.diagnostics.on(async (request, token) => {
    const doc = documents.get(request.textDocument.uri);
    const items = [];
    if (doc) {
        const env = await environment(doc);
        const source = withoutComments(doc.getText());
        if (isShaderLab(doc)) {
            const resolve = (file: TextDocument, spec: string) =>
                resolveInclude(spec, fileURLToPath(file.uri), env.root, env.editorIncludes);
            const results = new Map<number, boolean>();
            for (const entry of shaderEntries(doc.getText())) {
                if (token.isCancellationRequested) break;
                const definition = await findFunction(doc, entry.visible, entry.name, resolve, token);
                const missing = !definition.location && !definition.incomplete;
                results.set(entry.offset, (results.get(entry.offset) ?? true) && missing);
            }
            for (const [offset, missing] of results) {
                if (!missing || token.isCancellationRequested) continue;
                const name = /^[A-Za-z_]\w*/.exec(source.slice(offset))![0];
                items.push({
                    range: at(doc, offset, name.length).range,
                    severity: DiagnosticSeverity.Warning, source: 'UnityShaderAda',
                    message: 'Entry function not found in this program: ' + name
                });
            }
        }
        if (env.version && isShaderLab(doc)) {
            for (const issue of await compatibilityIssues(doc.getText(), env.root, env.version)) {
                items.push({
                    range: at(doc, issue.offset, issue.length).range,
                    severity: issue.severity === 'error' ? DiagnosticSeverity.Error : DiagnosticSeverity.Warning,
                    source: 'UnityShaderAda', message: issue.message
                });
            }
        }
        for (const inc of source.matchAll(includes)) {
            const spec = inc[1];
            if (!await resolveInclude(spec, fileURLToPath(doc.uri), env.root, env.editorIncludes)) {
                const offset = inc.index! + inc[0].lastIndexOf(spec);
                items.push({range: at(doc, offset, spec.length).range, severity: DiagnosticSeverity.Warning,
                    source: 'UnityShaderAda', message: 'Include could not be resolved in the project or configured Unity Editor: ' + spec});
            }
        }
    }
    return {kind: DocumentDiagnosticReportKind.Full, items};
});
documents.onDidOpen(async ({document}) => {
    if (!document.uri.startsWith('file:')) return;
    try {
        const env = await environment(document);
        await warnAboutHdrp(env.root, env.version, env.editorIncludes);
    } catch (error) {
        connection.console.warn('Could not check the Unity project for HDRP: ' + String(error));
    }
});
documents.listen(connection);
connection.listen();
