import {readFile} from 'node:fs/promises';
import * as path from 'node:path';
import {pathToFileURL} from 'node:url';
import {Location, Range, SymbolKind, type SymbolInformation} from 'vscode-languageserver/node';
import {TextDocument} from 'vscode-languageserver-textdocument';
import {isUnityProjectSource, unityProjectFiles} from './shaderCatalog';
import {shaderSourceSuffix, shaderSourceSymbols, type ShaderSourceSymbol} from './shaderSymbols';

export const shaderSymbolKinds: Record<ShaderSourceSymbol['kind'], SymbolKind> = {
    shader: SymbolKind.Namespace,
    pass: SymbolKind.Method,
    property: SymbolKind.Property,
    function: SymbolKind.Function,
    kernel: SymbolKind.Function,
    namespace: SymbolKind.Namespace,
    typedef: SymbolKind.TypeParameter,
    struct: SymbolKind.Struct,
    field: SymbolKind.Field,
    method: SymbolKind.Method
};

type FileSymbols = Map<string, SymbolInformation[]>;
const indexes = new Map<string, {expires: number; data: Promise<FileSymbols>}>();
const openIndexes = new WeakMap<TextDocument, {version: number; symbols: SymbolInformation[]}>();

export function invalidateShaderSymbolCatalog() {
    indexes.clear();
}

function fileSymbols(file: string, doc: TextDocument) {
    const existing = openIndexes.get(doc);
    if (existing?.version === doc.version) return existing.symbols;
    const symbols = shaderSourceSymbols(doc.getText(), path.extname(file)).map(symbol => ({
        name: symbol.name,
        kind: shaderSymbolKinds[symbol.kind],
        containerName: symbol.container ?? path.basename(file),
        location: Location.create(doc.uri, Range.create(doc.positionAt(symbol.start), doc.positionAt(symbol.end)))
    }));
    openIndexes.set(doc, {version: doc.version, symbols});
    return symbols;
}

async function readProject(root: string, editorIncludes?: string) {
    const files = await unityProjectFiles(root, editorIncludes, shaderSourceSuffix);
    const result: FileSymbols = new Map();
    for (const file of files) {
        const source = await readFile(file, 'utf8').catch(() => undefined);
        if (source !== undefined) {
            const doc = TextDocument.create(pathToFileURL(file).href, '', 0, source);
            result.set(file, fileSymbols(file, doc));
        }
    }
    return result;
}

export async function workspaceShaderSymbols(root: string, editorIncludes: string | undefined,
    open: () => Iterable<{file: string; document: TextDocument}>): Promise<SymbolInformation[]> {
    const key = root + '\0' + (editorIncludes ?? '');
    let index = indexes.get(key);
    if (!index || index.expires <= Date.now()) {
        index = {expires: Date.now() + 30_000, data: readProject(root, editorIncludes)};
        indexes.set(key, index);
    }
    const disk = await index.data;
    const sources = new Map(disk);
    for (const {file, document} of open()) {
        if (shaderSourceSuffix.test(file) && (sources.has(file) || isUnityProjectSource(root, file))) {
            sources.set(file, fileSymbols(file, document));
        }
    }
    return [...sources.values()].flat();
}

function includesInOrder(text: string, query: string) {
    let index = 0;
    for (const character of query) {
        index = text.indexOf(character, index);
        if (index < 0) return false;
        index++;
    }
    return true;
}

export function findWorkspaceShaderSymbols(symbols: readonly SymbolInformation[], query: string): SymbolInformation[] {
    const text = query.trim().toLowerCase();
    const ranks: SymbolInformation[][] = [[], [], [], [], []];
    const visited = new Set<string>();
    const words = text.split(/\s+/);
    for (const symbol of symbols) {
        const {uri, range} = symbol.location;
        const key = [uri, range.start.line, range.start.character, symbol.kind, symbol.name].join('\0');
        if (visited.has(key)) continue;
        visited.add(key);
        const name = symbol.name.toLowerCase();
        const context = name + ' ' + (symbol.containerName ?? '').toLowerCase();
        if (name === text) ranks[0].push(symbol);
        else if (name.startsWith(text)) ranks[1].push(symbol);
        else if (name.includes(text)) ranks[2].push(symbol);
        else if (words.every(word => context.includes(word))) ranks[3].push(symbol);
        else if (includesInOrder(name, text)) ranks[4].push(symbol);
    }
    return ranks.flat().slice(0, 400);
}
