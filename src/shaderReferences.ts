import { Region, regions, withoutComments } from './shader';

interface ShaderNameRange {
    name: string;
    start: number;
    end: number;
}

export interface ShaderDeclaration extends ShaderNameRange {
    kind: 'shader' | 'pass';
}

export interface ShaderReference extends ShaderNameRange {
    kind: 'fallback' | 'usePass';
}

export function canonicalUsePass(name: string): string {
    const prefixEnd = name.lastIndexOf('/') + 1;
    return name.slice(0, prefixEnd) + name.slice(prefixEnd).toUpperCase();
}

function scanShaderNames(source: string) {
    const declarations: ShaderDeclaration[] = [];
    const references: ShaderReference[] = [];
    const slots: Omit<ShaderReference, 'name'>[] = [];
    const blocks = regions(source);
    const byStart = new Map(blocks.map(block => [block.start, block]));
    const programs = blocks.filter(block => block.program);
    const scope: (Region | undefined)[] = [];
    const clean = withoutComments(source);
    const tokens = clean.matchAll(/"(?:\\.|[^"\\\r\n])*(?:(")|\\?(?=\r?$))|[A-Za-z_]\w*|[^\s]/gm);
    let programIndex = 0;
    let pending: Region | undefined;
    let last: RegExpMatchArray | undefined;


    for (const token of tokens) {
        const index = token.index!;
        const value = token[0];
        while (programIndex < programs.length && index >= programs[programIndex].end) programIndex++;
        if (programs[programIndex]?.start <= index) {
            last = undefined;
            pending = undefined;
            continue;
        }
        if (byStart.has(index)) pending = byStart.get(index);
        if (value === '{') {
            scope.push(pending);
            pending = undefined;
        } else if (value === '}') {
            scope.pop();
            pending = undefined;
        } else if (value.startsWith('"')) {
            const complete = token[1] === '"';
            const start = index + 1;
            const end = index + value.length - Number(complete);
            const range = {name: source.slice(start, end), start, end};
            const current = scope.at(-1);
            if (complete && range.name && last?.[0] === 'Shader' && scope.length === 0 && pending?.name === 'Shader') {
                declarations.push({kind: 'shader', ...range});
            } else if (complete && range.name && last?.[0] === 'Name' && current?.name === 'Pass') {
                const shader = scope.find(parent => parent?.name === 'Shader');
                if (shader?.label) declarations.push({kind: 'pass', ...range, name: shader.label + '/' + range.name.toUpperCase()});
            } else if (last?.[0] === 'Fallback' && current?.name === 'Shader') {
                slots.push({kind: 'fallback', start, end});
                if (complete && range.name) references.push({kind: 'fallback', ...range});
            } else if (last?.[0] === 'UsePass' && current?.name === 'SubShader') {
                slots.push({kind: 'usePass', start, end});
                if (complete && range.name.includes('/'))
                    references.push({kind: 'usePass', ...range, name: canonicalUsePass(range.name)});
            }
        } else if (!byStart.has(index)) {
            pending = undefined;
        }
        last = token;
    }
    return {declarations, references, slots};
}

export function shaderOccurrences(source: string): {declarations: ShaderDeclaration[]; references: ShaderReference[]} {
    const {declarations, references} = scanShaderNames(source);
    return {declarations, references};
}

export function shaderReferences(source: string) {
    const {declarations, references} = shaderOccurrences(source);
    const seen = new Set<string>();
    return {
        declarations: declarations.filter(({kind, name}) => {
            const key = kind + '\0' + name;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        }),
        references
    };
}

export function shaderReferenceCompletion(source: string, offset: number):
    {kind: ShaderReference['kind']; start: number; end: number; prefix: string} | undefined {
    const slot = scanShaderNames(source).slots.find(slot => slot.start <= offset && offset <= slot.end);
    return slot && {...slot, prefix: source.slice(slot.start, offset)};
}
