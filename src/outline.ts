import { DocumentSymbol, Range, SymbolKind } from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { Region, regions } from './shader';
import { shaderLabRenderStateSymbols } from './shaderLabRenderStateSymbols';
import { shaderSymbolKinds } from './shaderSymbolCatalog';
import { shaderSourceSymbols } from './shaderSymbols';

export function shaderOutline(document: TextDocument, extension = '.shader'): DocumentSymbol[] {
    const roots: DocumentSymbol[] = [];
    const symbols = new Map<Region, DocumentSymbol>();
    const source = document.getText();
    const blocks = extension.toLowerCase() === '.shader' ? regions(source) : [];
    const parents = new Map<number, DocumentSymbol>();
    for (const region of blocks) {
        const start = document.positionAt(region.start);
        const symbol = DocumentSymbol.create(
            region.label ? region.name + ' ' + region.label : region.name,
            undefined,
            region.program ? SymbolKind.Module : SymbolKind.Namespace,
            Range.create(start, document.positionAt(region.end)),
            Range.create(start, document.positionAt(region.start + region.name.length)),
            [],
        );
        symbols.set(region, symbol);
        parents.set(region.start, symbol);
        let parent = region.parent;
        while (parent && !symbols.has(parent)) parent = parent.parent;
        const children = parent ? symbols.get(parent)!.children! : roots;
        children.push(symbol);
    }
    if (blocks.length) {
        for (const state of shaderLabRenderStateSymbols(source, blocks)) {
            const start = document.positionAt(state.start);
            const symbol = DocumentSymbol.create(state.name, undefined, SymbolKind.Property,
                Range.create(start, document.positionAt(state.end)),
                Range.create(start, document.positionAt(state.selectionEnd)));
            symbols.get(state.parent)!.children!.push(symbol);
        }
    }
    for (const declaration of shaderSourceSymbols(source, extension, blocks)) {
        if (declaration.kind === 'shader' || declaration.kind === 'pass') continue;
        const selection = Range.create(document.positionAt(declaration.start), document.positionAt(declaration.end));
        const extent = declaration.extent;
        const range = extent ? Range.create(document.positionAt(extent.start), document.positionAt(extent.end)) : selection;
        const symbol = DocumentSymbol.create(declaration.name, declaration.kind === 'kernel' ? 'Compute kernel' : declaration.detail,
            shaderSymbolKinds[declaration.kind], range, selection, []);
        if (declaration.kind === 'struct' || declaration.kind === 'namespace') parents.set(declaration.start, symbol);
        const parent = declaration.parentStart === undefined ? undefined : parents.get(declaration.parentStart);
        (parent?.children ?? roots).push(symbol);
    }
    const order = (items: DocumentSymbol[]) => {
        items.sort((left, right) => left.range.start.line - right.range.start.line ||
            left.range.start.character - right.range.start.character);
        for (const item of items) if (item.children?.length) order(item.children);
    };
    order(roots);
    return roots;
}
