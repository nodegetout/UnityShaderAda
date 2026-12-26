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

export function shaderReferences(source: string): {declarations: ShaderDeclaration[]; references: ShaderReference[]} {
    const declarations: ShaderDeclaration[] = [];
    const references: ShaderReference[] = [];
    const declared = new Set<string>();
    const blocks = regions(source);
    const byStart = new Map(blocks.map(block => [block.start, block]));
    const programs = blocks.filter(block => block.program);
    const scope: (Region | undefined)[] = [];
    const clean = withoutComments(source);
    const tokens = clean.matchAll(/"(?:\\.|[^"\\\r\n])*"|[A-Za-z_]\w*|[^\s]/g);
    let programIndex = 0;
    let pending: Region | undefined;
    let last: RegExpMatchArray | undefined;

    function add(kind: ShaderDeclaration['kind'], range: ShaderNameRange) {
        const key = kind + '\0' + range.name;
        if (declared.has(key)) return;
        declared.add(key);
        declarations.push({kind, ...range});
    }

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
        } else if (value.startsWith('"') && value.endsWith('"') && value.length > 2) {
            const range = {name: value.slice(1, -1), start: index + 1, end: index + value.length - 1};
            const current = scope.at(-1);
            if (last?.[0] === 'Shader' && scope.length === 0 && pending?.name === 'Shader') {
                add('shader', range);
            } else if (last?.[0] === 'Name' && current?.name === 'Pass') {
                const shader = scope.find(parent => parent?.name === 'Shader');
                if (shader?.label) add('pass', {...range, name: shader.label + '/' + range.name.toUpperCase()});
            } else if (last?.[0] === 'Fallback' && current?.name === 'Shader') {
                references.push({kind: 'fallback', ...range});
            } else if (last?.[0] === 'UsePass' && current?.name === 'SubShader' && range.name.includes('/')) {
                references.push({kind: 'usePass', ...range, name: canonicalUsePass(range.name)});
            }
        } else if (!byStart.has(index)) {
            pending = undefined;
        }
        last = token;
    }
    return {declarations, references};
}
