import {cleanHlsl, hlslTokens} from './hlslSignatures';
import type {Segment} from './shader';

interface NamespaceScope {
    path: string;
    segment: Segment;
}

const identifier = /^[A-Za-z_]\w*$/;
const statementWord = /^(?:return|case|else|typedef|struct)$/;

export function hlslNamespaceScopes(segment: Segment): NamespaceScope[] {
    const scopes: NamespaceScope[] = [{path: '', segment}];
    if (!/\bnamespace\b/.test(segment.text)) return scopes;
    const tokens = hlslTokens(cleanHlsl(segment.text));
    const braces: (NamespaceScope | undefined)[] = [];
    for (let index = 0; index < tokens.length; index++) {
        const token = tokens[index];
        const parent = braces.at(-1);
        const rootOrNamespace = !braces.length || parent !== undefined;
        const name = tokens[index + 1]?.[0];
        if (rootOrNamespace && token[0] === 'namespace' && identifier.test(name ?? '') && tokens[index + 2]?.[0] === '{') {
            const open = tokens[index + 2].index! + 1;
            const scope = {path: parent ? parent.path + '::' + name : name,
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

export function hlslNamespaceCompletion(source: string, offset: number, segment: Segment) {
    const prefix = source.slice(segment.offset, offset);
    const tail = /((?:(?:[A-Za-z_]\w*)?[ \t]*::[ \t]*)+)([A-Za-z_]\w*)?$/.exec(prefix);
    if (!tail) return;
    const tokens = hlslTokens(cleanHlsl(tail[1]));
    const qualifier = hlslNamespaceQualifier(tokens, tokens.length);
    if (qualifier === undefined) return;
    return {qualifier, prefix: tail[2] ?? '', start: offset - (tail[2]?.length ?? 0),
        end: offset + (/^\w*/.exec(source.slice(offset))?.[0].length ?? 0)};
}
