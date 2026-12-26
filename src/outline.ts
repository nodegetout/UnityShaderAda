import { DocumentSymbol, Range, SymbolKind } from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { Region, regions } from './shader';

export function shaderOutline(document: TextDocument): DocumentSymbol[] {
    const roots: DocumentSymbol[] = [];
    const symbols = new Map<Region, DocumentSymbol>();
    for (const region of regions(document.getText())) {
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
        let parent = region.parent;
        while (parent && !symbols.has(parent)) parent = parent.parent;
        const children = parent ? symbols.get(parent)!.children! : roots;
        children.push(symbol);
    }
    return roots;
}
