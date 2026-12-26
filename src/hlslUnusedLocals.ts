import {scanHlslFunctionBindings} from './hlslFunctionBindings';
import {hlslStructs} from './hlslMembers';
import {cleanHlsl, hlslTokens} from './hlslSignatures';
import {withoutComments, type Segment} from './shader';
import {hlslLocalProbe, isHlslIdentifierForRename} from './sourceSymbols';
import {hlslUnusedAssignments, type HlslLocalUse, type HlslUnusedAssignment} from './hlslAssignmentFlow';

interface Span { start: number; end: number }

export interface HlslUnusedLocal extends Span {
    name: string;
    assigned: boolean;
    removal?: Span;
}

const identifier = /^[A-Za-z_]\w*$/;
const numeric = '(?:bool|int|uint|dword|float|half|fixed|double|min16float|min10float|min16int|min12int|min16uint)(?:[1-4](?:x[1-4])?)?';
const literal = '(?:true|false|[+-]?[ \\t]*(?:0[xX][0-9a-fA-F]+[uU]?|(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?[fFhHlLuU]?))';
const numericType = new RegExp('^' + numeric + '$');
const numericLiteral = new RegExp('^' + literal + '$');
const simpleDeclaration = new RegExp('^[ \\t]*(?:const[ \\t]+)?' + numeric + '[ \\t]+([A-Za-z_]\\w*)' +
    '[ \\t]*(?:=[ \\t]*' + literal + '[ \\t]*)?;[ \\t]*$');

function removable(segment: Segment, name: string, offset: number, previous: string) {
    if (!/^[{};]$/.test(previous)) return;
    const cursor = offset - segment.offset;
    const start = Math.max(segment.text.lastIndexOf('\n', cursor - 1), segment.text.lastIndexOf('\r', cursor - 1)) + 1;
    const tail = /^[^\r\n]*(?:\r\n|\r|\n|$)/.exec(segment.text.slice(start))![0];
    const statement = tail.replace(/\r\n|[\r\n]$/, '');
    const match = simpleDeclaration.exec(statement);
    if (match?.[1] === name) return {start: segment.offset + start, end: segment.offset + start + tail.length};
}

interface LocalDeclaration extends HlslUnusedLocal { read: boolean; mask?: bigint }

/** Find unused local variables and assignments using the same lexical binding rules. */
export function hlslLocalDiagnostics(segment: Segment, macros: ReadonlySet<string> = new Set(), uncertain: readonly Span[] = []) {
    const locals: HlslUnusedLocal[] = [];
    const assignments: HlslUnusedAssignment[] = [];
    const scan = scanHlslFunctionBindings(segment);
    if (!scan.balanced || /\\(?:\r\n|\r|\n)/.test(withoutComments(segment.text))) return {locals, assignments};
    const names = new Set([...macros, ...scan.macroNames]);
    const functions = scan.declarations.flatMap(declaration =>
        !declaration.qualified && declaration.definition ? [declaration.definition] : []);
    for (const struct of hlslStructs(segment)) functions.push(...struct.methods ?? []);
    for (const fn of functions) {
        if (fn.end - fn.start > 32768 || uncertain.some(span => span.start < fn.end && fn.start < span.end)) continue;
        const text = segment.text.slice(fn.start - segment.offset, fn.end - segment.offset);
        const clean = cleanHlsl(text);
        if (/^[ \t]*#/m.test(withoutComments(text)) || /\b(?:switch|typedef|struct|class|goto|asm)\b/.test(clean)) continue;
        const tokens = hlslTokens(clean);
        if (tokens.length > 4096 || tokens.some(token => names.has(token[0]))) continue;
        const probe = hlslLocalProbe({text, offset: fn.start});
        const declarations = new Map<number, LocalDeclaration>();
        const flowUses = new Map<number, {local: LocalDeclaration; use: HlslLocalUse}>();
        const usedNames = new Set<string>();
        for (const [index, token] of tokens.entries()) {
            const start = fn.start + token.index;
            const name = token[0];
            const previous = tokens[index - 1]?.[0] ?? '';
            if (start <= fn.body || !/^[=;,\[:]$/.test(tokens[index + 1]?.[0] ?? '') ||
                !(identifier.test(previous) || previous === ',' || previous === '>') ||
                !isHlslIdentifierForRename(name)) continue;
            const local = probe(name, start);
            if (local.kind !== 'variable' || local.declaration?.start !== start || local.nonValue) continue;
            const boundary = index - (tokens[index - 2]?.[0] === 'const' ? 3 : 2);
            const removal = removable(segment, name, start, tokens[boundary]?.[0] ?? '');
            const declaration: LocalDeclaration = {name, start, end: start + name.length, assigned: false, read: false, removal};
            const next = tokens[index + 1]?.[0];
            // Restrict complete writes to ordinary numeric locals. A static or
            // qualified local can be observable outside this invocation.
            if (numericType.test(previous) && /^[{;}(]$/.test(tokens[index - 2]?.[0] ?? '') && (next === '=' || next === ';')) {
                declaration.mask = 1n << BigInt(declarations.size);
                if (next === '=') flowUses.set(index, {local: declaration, use: {mask: declaration.mask, write: 'initializer'}});
            }
            declarations.set(start, declaration);
            usedNames.add(name);
        }
        for (const [index, token] of tokens.entries()) {
            const start = fn.start + token.index;
            const name = token[0];
            const previous = tokens[index - 1]?.[0] ?? '';
            const next = tokens[index + 1];
            if (!usedNames.has(name) || start <= fn.body || declarations.has(start) ||
                ['.', '::', '->'].includes(previous) || next?.[0] === '::') continue;
            const local = probe(name, start);
            if (!local.declaration || (local.nonValue && !local.typeArgument)) continue;
            const declaration = declarations.get(local.declaration.start);
            if (!declaration) continue;
            const assignment = next?.[0] === '=' && clean[next.index + 1] !== '=';
            if (assignment) declaration.assigned = true;
            else declaration.read = true;
            if (declaration.mask) flowUses.set(index, {local: declaration,
                use: {mask: declaration.mask, ...(assignment ? {write: 'assignment'} : {})}});
        }
        for (const {read, removal, name, start, end, assigned} of declarations.values()) {
            if (!read) locals.push({name, start, end, assigned, ...(removal && !assigned ? {removal} : {})});
        }
        const flow = new Map<number, HlslLocalUse>();
        for (const [index, {local, use}] of flowUses) if (local.read) flow.set(index, use);
        if ([...flow.values()].some(use => use.write))
            assignments.push(...hlslUnusedAssignments({text, offset: fn.start}, tokens, fn.body - fn.start, flow, numericLiteral));
    }
    const byOffset = (left: Span, right: Span) => left.start - right.start;
    return {locals: locals.sort(byOffset), assignments: assignments.sort(byOffset)};
}

export function hlslUnusedLocals(segment: Segment, macros: ReadonlySet<string> = new Set()) {
    return hlslLocalDiagnostics(segment, macros).locals;
}
