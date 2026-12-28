import { regions, withoutComments } from './shader';
import { inCommentOrString } from './shaderCompletion';

// Unity Manual: SL-Blend, SL-BlendOp, SL-ColorMask, SL-Cull, SL-ZWrite,
// SL-ZTest, SL-ZClip and SL-Stencil (Unity 6000.0).
const factors = ['Zero', 'One', 'SrcColor', 'SrcAlpha', 'SrcAlphaSaturate', 'DstColor', 'DstAlpha',
    'OneMinusSrcColor', 'OneMinusSrcAlpha', 'OneMinusDstColor', 'OneMinusDstAlpha'];
const arithmeticOps = ['Add', 'Sub', 'RevSub', 'Min', 'Max'];
const logicalOps = ['LogicalClear', 'LogicalSet', 'LogicalCopy', 'LogicalCopyInverted', 'LogicalNoop',
    'LogicalInvert', 'LogicalAnd', 'LogicalNand', 'LogicalOr', 'LogicalNor', 'LogicalXor', 'LogicalEquiv',
    'LogicalAndReverse', 'LogicalAndInverted', 'LogicalOrReverse', 'LogicalOrInverted'];
const compare = ['Never', 'Less', 'LEqual', 'Equal', 'GEqual', 'Greater', 'NotEqual', 'Always'];
const stencilOps = ['Keep', 'Zero', 'Replace', 'IncrSat', 'DecrSat', 'Invert', 'IncrWrap', 'DecrWrap'];
const targets = ['0', '1', '2', '3', '4', '5', '6', '7'];
const masks = ['0', ...Array.from({length: 15}, (_, i) =>
    [...'RGBA'].filter((_, component) => (i + 1) & (1 << component)).join(''))];
const toggles = ['On', 'Off'];
const drawCommands = ['blend', 'blendop', 'colormask', 'cull', 'zwrite', 'ztest', 'zclip', 'offset',
    'stencil', 'name', 'tags', 'lod', 'alphatomask', 'conservative', 'pass', 'usepass', 'grabpass',
    'hlslprogram', 'cgprogram', 'hlslinclude', 'cginclude'];
const stencilCommands = ['ref', 'readmask', 'writemask',
    ...['comp', 'pass', 'fail', 'zfail'].flatMap(command => ['', 'front', 'back'].map(face => command + face))];
const parameterToken = /\[\s*\w+\s*\]|\w+|[^\s]/g;

function isValue(token: string, values: readonly string[]): boolean {
    return token.startsWith('[') || values.some(value => value.toLowerCase() === token.toLowerCase());
}

function valuesAfter(command: string, word: string, previous: string[], suffix: string[], stencil: boolean): string[] {
    if (stencil) {
        if (previous.length || /^(?:ref|readmask|writemask)$/.test(command)) return [];
        return command.startsWith('comp') ? compare : stencilOps;
    }

    if (command === 'blend' || command === 'blendop') {
        const hasTarget = targets.includes(previous[0]);
        const operands = hasTarget ? previous.slice(1) : previous;
        const comma = operands.indexOf(',');
        const nextIsComma = suffix[0] === ',';
        const nextOperand = suffix[0] ?? '';
        const nextFactor = isValue(nextOperand, factors);
        if (!previous.length && targets.includes(word) &&
            (command === 'blend' ? nextFactor : isValue(nextOperand, arithmeticOps) || isValue(nextOperand, logicalOps)))
            return targets;
        const replacesSingleFactor = command === 'blend' && nextFactor && !isValue(suffix[1] ?? '', factors);
        const targetOptions = previous.length || nextIsComma || replacesSingleFactor ? [] : targets;
        if (command === 'blendop') {
            if (comma === -1 && !operands.length) {
                return [...targetOptions, ...arithmeticOps, ...(nextIsComma ? [] : logicalOps)];
            }
            return comma === 1 && operands.length === 2 && isValue(operands[0], arithmeticOps) ? arithmeticOps : [];
        }
        if (comma === -1) {
            if (!operands.length) return [...targetOptions, ...(nextFactor ? [] : ['Off']), ...factors];
            if (operands.length === 1 && isValue(operands[0], factors)) return factors;
            return [];
        }
        if (comma !== 2 || !operands.slice(0, 2).every(token => isValue(token, factors))) return [];
        return operands.length === 3 || operands.length === 4 && isValue(operands[3], factors) ? factors : [];
    }

    if (command === 'colormask') {
        if (!previous.length) return masks;
        return previous.length === 1 && isValue(previous[0].toUpperCase(), masks) ? targets : [];
    }
    if (previous.length) return [];
    if (command === 'cull') return ['Back', 'Front', 'Off'];
    if (command === 'ztest') return ['Disabled', ...compare];
    if (command === 'zwrite' || command === 'alphatomask') return toggles;
    if (command === 'zclip') return ['True', 'False'];
    return [];
}

export function renderStateCompletion(source: string, offset: number):
    {start: number; end: number; values: string[]} | undefined {
    const prefix = source.slice(0, offset);
    if (inCommentOrString(prefix)) return;
    const blocks = regions(prefix + ' ');
    const active = blocks.filter(block => block.start <= offset && offset < block.end).at(-1);
    if (!active || !['Pass', 'SubShader', 'Stencil'].includes(active.name)) return;
    const stencil = active.name === 'Stencil';
    const commands = stencil ? stencilCommands : drawCommands;
    const clean = withoutComments(source);
    const programs = blocks.filter(block => block.program);
    const scopeText = clean.slice(active.start, offset);
    let depth = 0;
    for (const token of scopeText.matchAll(/"(?:\\.|[^"\\\r\n])*"|[{}]/g)) {
        const position = active.start + token.index!;
        if (programs.some(program => program.start <= position && position < program.end)) continue;
        if (token[0] === '{') depth++;
        if (token[0] === '}') depth--;
    }
    if (depth !== 1) return;
    const lineStart = Math.max(active.start, prefix.lastIndexOf('\n') + 1);
    const lineEnd = clean.indexOf('\n', offset);
    const before = clean.slice(lineStart, offset);
    const after = clean.slice(offset, lineEnd < 0 ? clean.length : lineEnd);
    const start = offset - (before.match(/\w*$/)?.[0].length ?? 0);
    const end = offset + (after.match(/^\w*/)?.[0].length ?? 0);
    const word = clean.slice(start, end).toLowerCase();
    // A command being typed is never treated as the previous command's value.
    if (commands.includes(word)) return;
    const args = clean.slice(lineStart, start).split(/[{};]/).at(-1) ?? '';
    if (/\[[^\]]*$/.test(args) || /^\s*\[/.test(clean.slice(end, lineEnd < 0 ? clean.length : lineEnd))) return;
    const tokens = args.match(parameterToken) ?? [];
    let commandIndex = tokens.length - 1;
    while (commandIndex >= 0 && !commands.includes(tokens[commandIndex].toLowerCase())) commandIndex--;
    if (commandIndex < 0) return;
    const values = valuesAfter(tokens[commandIndex].toLowerCase(), word, tokens.slice(commandIndex + 1),
        clean.slice(end, lineEnd < 0 ? clean.length : lineEnd).match(parameterToken) ?? [], stencil);
    if (word && commands.some(command => command.startsWith(word)) &&
        !values.some(value => value.toLowerCase().startsWith(word))) return;
    return values.length ? {start, end, values} : undefined;
}
