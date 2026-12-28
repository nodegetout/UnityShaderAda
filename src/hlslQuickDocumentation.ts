import {hlslNamespaceAt, hlslNamespaceScopes} from './hlslNamespaces';
import {hlslSignatures} from './hlslSignatures';
import {hlslVisibleSymbolLookup} from './sourceSymbols';
import type {Segment} from './shader';

export function hlslQuickDeclaration(segment: Segment, source: string, name: string, offset: number) {
    const scope = hlslNamespaceAt(hlslNamespaceScopes(segment), offset);
    const signature = hlslSignatures([{...scope.segment, originalText: source}], name, offset)[0];
    if (signature) {
        const syntax = signature.label + (signature.returnSemantic ? ' : ' + signature.returnSemantic : '');
        return {syntax, namespace: scope.path, signature};
    }
    const alias = hlslVisibleSymbolLookup([scope.segment])(name, offset + name.length + 1)?.typeDeclaration;
    if (alias?.kind === 'alias' && alias.start <= offset && offset < alias.end)
        return {syntax: source.slice(alias.start, alias.end), namespace: scope.path, signature: undefined};
}
