import {cleanHlsl, hlslTokens} from './hlslSignatures';
import type {Segment} from './shader';

interface NamespaceScope {
    path: string;
    segment: Segment;
}

const identifier = /^[A-Za-z_]\w*$/;
const statementWord = /^(?:return|case|else|typedef|struct)$/;

export function hlslNamespaceScopes(segment: Segment, inherited = ''): NamespaceScope[] {
    const scopes: NamespaceScope[] = [{path: inherited, segment}];
    if (!/\bnamespace\b/.test(segment.text)) return scopes;
    const tokens = hlslTokens(cleanHlsl(segment.text));
    const braces: (NamespaceScope | undefined)[] = [];
    for (let index = 0; index < tokens.length; index++) {
        const token = tokens[index];
        const parent = braces.length ? braces.at(-1) : scopes[0];
        const name = tokens[index + 1]?.[0];
        if (parent && token[0] === 'namespace' && identifier.test(name ?? '') && tokens[index + 2]?.[0] === '{') {
            const open = tokens[index + 2].index! + 1;
            const scope = {path: parent.path ? parent.path + '::' + name : name,
                segment: {offset: segment.offset + open, text: segment.text.slice(open)}};
            scopes.push(scope);
            braces.push(scope);
            index += 2;
        } else if (token[0] === '{') {
            braces.push(undefined);
        } else if (token[0] === '}') {
            const scope = braces.pop();
            if (scope) scope.segment.text = segment.text.slice(scope.segment.offset - segment.offset, token.index);
        }
    }
    return scopes;
}

export function hlslNamespaceAt(scopes: readonly NamespaceScope[], offset: number) {
    for (let index = scopes.length - 1; index > 0; index--) {
        const {segment} = scopes[index];
        if (segment.offset <= offset && offset <= segment.offset + segment.text.length) return scopes[index];
    }
    return scopes[0];
}

export function hlslNamespaceQualifier(tokens: readonly RegExpMatchArray[], index: number) {
    if (tokens[index - 1]?.[0] !== '::') return;
    const components: string[] = [];
    for (let cursor = index - 2;; cursor -= 2) {
        const word = tokens[cursor]?.[0] ?? '';
        if (!identifier.test(word) || statementWord.test(word)) return '::' + components.join('::');
        components.unshift(word);
        if (tokens[cursor - 1]?.[0] !== '::') return components.join('::');
    }
}

export function enclosingHlslNamespaces(namespace: string) {
    const parts = namespace ? namespace.split('::') : [];
    return Array.from({length: parts.length + 1}, (_, depth) => parts.slice(0, parts.length - depth).join('::'));
}

export function joinHlslNamespace(outer: string, inner: string) {
    return outer && inner ? outer + '::' + inner : outer || inner;
}

export function resolveHlslNamespace(qualifier: string, namespace: string, exists: (name: string) => boolean) {
    if (qualifier.startsWith('::')) {
        const absolute = qualifier.slice(2);
        return !absolute || exists(absolute) ? absolute : undefined;
    }
    return enclosingHlslNamespaces(namespace).map(parent => joinHlslNamespace(parent, qualifier)).find(exists);
}

export function hlslNamespaceCompletion(source: string, offset: number, segment: Segment) {
    const line = Math.max(source.lastIndexOf('\n', offset - 1), source.lastIndexOf('\r', offset - 1));
    const prefix = source.slice(Math.max(segment.offset, line + 1), offset);
    const tail = /((?:(?:[A-Za-z_]\w*)?[ \t]*::[ \t]*)+)([A-Za-z_]\w*)?$/.exec(prefix);
    if (!tail) return;
    const tokens = hlslTokens(cleanHlsl(tail[1]));
    const qualifier = hlslNamespaceQualifier(tokens, tokens.length);
    if (qualifier === undefined) return;
    return {qualifier, prefix: tail[2] ?? '', start: offset - (tail[2]?.length ?? 0),
        end: offset + (/^\w*/.exec(source.slice(offset))?.[0].length ?? 0)};
}
