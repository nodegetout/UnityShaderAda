import {hlslRawTypeArgument} from './hlslResources';
import {Segment} from './shader';
import {inCommentOrString} from './shaderCompletion';
import {hlslDocumentationAt} from './hlslDocumentation';

const identifier = /^[A-Za-z_]\w*$/;
const notFunction = /^(?:if|for|while|switch|return|sizeof|register|packoffset|defined)$/;

export function cleanHlsl(source: string, keepStrings = false) {
    const blank = (match: string) => match.replace(/[^\r\n]/g, ' ');
    const trivia = /"(?:\\(?:\r\n|[\s\S])|[^"\\\r\n])*"?|'(?:\\(?:\r\n|[\s\S])|[^'\\\r\n])*'?|\/\/(?:\\\r?\n|[^\r\n])*|\/\*[\s\S]*?(?:\*\/|$)/g;
    return source.replace(trivia, match => keepStrings && match.startsWith('"') ? match : blank(match))
        .replace(/^[ \t]*#(?:\\\r?\n|[^\r\n])*/gm, blank);
}

export function hlslTokens(source: string) {
    return [...source.matchAll(/"(?:\\.|[^"\\\r\n])*"|[A-Za-z_]\w*|::|->|[^\s]/g)];
}

export function activeHlslCall(source: string, offset: number, directOnly = false): {name: string; argument: number} | undefined {
    const call = activeHlslCallSite(source, offset);
    if (call && (!directOnly || !call.qualified)) return {name: call.name, argument: call.argument};
}

export function activeHlslCallSite(source: string, offset: number) {
    const prefix = source.slice(0, offset);
    if (inCommentOrString(prefix)) return;
    const clean = cleanHlsl(prefix);
    const sourceTokens = hlslTokens(clean);
    const word = (index: number) => sourceTokens[index]?.[0] ?? '';
    const memberTemplates = new Map<number, {type: string; nameIndex: number; start: number}>();
    const stack: {close: string; call?: {name: string; start: number; qualified: boolean; argumentStart: number; template?: {type: string; start: number};
        arguments: {start: number; end: number}[]}}[] = [];
    for (let i = 0; i < sourceTokens.length; i++) {
        const token = sourceTokens[i][0];
        const previous = sourceTokens[i - 1]?.[0] ?? '';
        const current = stack.at(-1);
        if (token === '<') {
            const generic = hlslRawTypeArgument(word, i);
            if (generic) memberTemplates.set(generic.next, {type: generic.type, nameIndex: i - 1, start: sourceTokens[i + 1].index!});
        }
        if (token === '(' || token === '[' || token === '{') {
            const template = memberTemplates.get(i);
            const nameIndex = template?.nameIndex ?? i - 1;
            const candidate = word(nameIndex);
            const name = token === '(' && identifier.test(candidate) && !notFunction.test(candidate) ? candidate : undefined;
            const close = token === '(' ? ')' : token === '[' ? ']' : '}';
            const qualified = ['.', '::', '->'].includes(word(nameIndex - 1));
            stack.push({close, call: name ? {name, start: sourceTokens[nameIndex].index!, qualified,
                ...(template && {template: {type: template.type, start: template.start}}),
                argumentStart: sourceTokens[i].index! + 1, arguments: []} : undefined});
        } else if (token === '<' && identifier.test(previous) && /^\w*Buffer$|^Texture|^RWTexture|^(?:vector|matrix)$/.test(previous)) {
            stack.push({close: '>'});
        } else if (token === current?.close) {
            stack.pop();
        } else if (token === ',' && current?.call) {
            const end = sourceTokens[i].index!;
            current.call.arguments.push({start: current.call.argumentStart, end});
            current.call.argumentStart = end + 1;
        }
    }
    for (let i = stack.length - 1; i >= 0; i--) {
        const scope = stack[i];
        if (scope.close === '}') break;
        if (scope.call) {
            const {name, start, qualified, template, argumentStart, arguments: completed} = scope.call;
            const current = clean.slice(argumentStart).trim() ? [{start: argumentStart, end: offset}] : [];
            return {name, start, qualified, ...(template && {template}), argument: completed.length, arguments: [...completed, ...current],
                closing: stack.map(item => item.close).reverse().join('')};
        }
    }
}

export interface HlslSignature {
    label: string;
    parameters: [number, number][];
    returnSemantic?: string;
    documentation?: {
        summary: string;
        returns?: string;
        parameters: (string | undefined)[];
    };
}

export interface HlslSignatureSegment extends Segment {
    originalText?: string;
}

export function makeHlslSignature(returnType: string, name: string, args: readonly string[]): HlslSignature {
    let label = returnType + ' ' + name + '(';
    const parameters: [number, number][] = [];
    for (const arg of args) {
        if (parameters.length) label += ', ';
        parameters.push([label.length, label.length + arg.length]);
        label += arg;
    }
    return {label: label + ')', parameters};
}

export function hlslSignatures(segments: readonly HlslSignatureSegment[], name: string, declarationOffset?: number): HlslSignature[] {
    if (!identifier.test(name) || notFunction.test(name)) return [];
    const signatures = new Map<string, HlslSignature>();
    const conflictingDocumentation = new Set<string>();
    for (const segment of segments) {
        const source = cleanHlsl(segment.text);
        const lexed = hlslTokens(source);
        let statement = 0;
        for (let i = 0; i < lexed.length; i++) {
            const word = lexed[i][0];
            if (/^[;{}]$/.test(word) || /^(?:HLSL|CG)(?:PROGRAM|INCLUDE)$/.test(word)) {
                statement = i + 1;
                continue;
            }
            if (word !== name || lexed[i+1]?.[0] !== '(' || i <= statement) continue;
            if (declarationOffset !== undefined && segment.offset + lexed[i].index !== declarationOffset) continue;
            const returnType = source.slice(lexed[statement].index, lexed[i].index)
                .replace(/\[[^\]]*\]/g, '').trim().replace(/\s+/g, ' ');
            if (!/^[a-z_][\w\s:<>,]*$/i.test(returnType) ||
                /\b(?:return|discard|if|while|for|else|case|switch)\b/.test(returnType)) continue;

            let depth = 0;
            let start = i + 2;
            let end = start;
            const args: string[] = [];
            for (; end < lexed.length; end++) {
                const token = lexed[end][0];
                if (depth === 0 && (token === ',' || token === ')')) {
                    if (start < end) {
                        const value = source.slice(lexed[start].index, lexed[end].index).trim().replace(/\s+/g, ' ');
                        args.push(value);
                    } else if (token === ',') break;
                    start = end + 1;
                    if (token === ')') break;
                } else if ('([<{'.includes(token)) depth++;
                else if (')]}>'.includes(token)) depth--;
                if (depth < 0 || token === ';') break;
            }
            const after = lexed[end+1]?.[0];
            if (lexed[end]?.[0] !== ')' || !after || !['{', ';', ':'].includes(after)) continue;
            if (after === ':' &&
                (!identifier.test(lexed[end+2]?.[0] ?? '') || !['{',';'].includes(lexed[end+3]?.[0] ?? ''))) continue;
            if (args.length === 1 && args[0] === 'void') args.length = 0;
            if (!args.every(arg => /^(?:::\s*)?[A-Za-z_]\w*(?:\s*::\s*\w+)*(?:\s*<[^]+?>)?\s+[A-Za-z_:]/.test(arg))) continue;
            const signature = makeHlslSignature(returnType, name, args);
            if (after === ':') signature.returnSemantic = lexed[end + 2][0];
            const previous = signatures.get(signature.label);
            const originalText = segment.originalText;
            if (originalText && !conflictingDocumentation.has(signature.label)) {
                const documentation = hlslDocumentationAt(originalText, segment.offset + lexed[statement].index);
                if (documentation) {
                    signature.documentation = {
                        summary: documentation.summary,
                        returns: documentation.returns,
                        parameters: args.map(arg => {
                            const parameter = /\b([A-Za-z_]\w*)\s*(?=\[|:(?!:)|=|$)/.exec(arg)?.[1];
                            return parameter ? documentation.parameters.get(parameter) : undefined;
                        })
                    };
                }
            }
            if (!previous) signatures.set(signature.label, signature);
            else if (!previous.documentation && signature.documentation) previous.documentation = signature.documentation;
            else if (previous.documentation && signature.documentation &&
                JSON.stringify(previous.documentation) !== JSON.stringify(signature.documentation)) {
                delete previous.documentation;
                conflictingDocumentation.add(signature.label);
            }
        }
    }
    return [...signatures.values()];
}
