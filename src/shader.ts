export interface Region {
    name: string;
    start: number;
    end: number;
    parent?: Region;
    label?: string;
    program?: boolean;
    shared?: boolean;
}

// Preserve UTF-16 offsets and line endings so LSP locations can use the original buffer.
export function withoutComments(source: string): string {
    return source.replace(/"(?:\\.|[^"\\\n])*"|\/\/(?:\\(?:\r\n|\r|\n)|[^\r\n])*|\/\*[\s\S]*?(?:\*\/|$)/g,
        token => token.startsWith('"') ? token : token.replace(/[^\r\n]/g, ' '));
}

export function regions(source: string): Region[] {
    const clean = withoutComments(source);
    const tokens = clean.matchAll(/"(?:\\.|[^"\\\n])*"|\b\w+\b|[{}]/g);
    const result: Region[] = [];
    const stack: Region[] = [];
    let pending: Region | undefined;
    let program: Region | undefined;
    for (const match of tokens) {
        const word = match[0];
        const start = match.index!;
        if (program) {
            if (word === (program.name.startsWith('CG') ? 'ENDCG' : 'ENDHLSL')) {
                program.end = start + word.length;
                program = undefined;
            }
            continue;
        }
        if (/^(CG|HLSL)(PROGRAM|INCLUDE)$/.test(word)) {
            program = { name: word, start, end: source.length, program: true,
                shared: word.endsWith('INCLUDE'), parent: stack.at(-1) };
            result.push(program);
        } else if (/^(Shader|SubShader|Properties|Pass|Tags|Stencil)$/.test(word)) {
            pending = { name: word, start, end: source.length, parent: stack.at(-1) };
        } else if (word.startsWith('"')) {
            if (pending?.name === 'Shader') pending.label = word.slice(1, -1);
            const current = stack.at(-1);
            if (current?.name === 'Pass' && /\bName[ \t\r\n]*$/.test(clean.slice(current.start, start))) {
                current.label = word.slice(1, -1);
            }
        } else if (word === '{') {
            const region = pending ?? { name: '', start, end: source.length, parent: stack.at(-1) };
            if (region.name) result.push(region);
            stack.push(region);
            pending = undefined;
        } else if (word === '}') {
            const region = stack.pop();
            if (region) region.end = start + 1;
            pending = undefined;
        } else {
            pending = undefined;
        }
    }
    return result;
}

export interface Segment { text: string; offset: number }

export function visibleSegments(source: string, offset: number, shaderlab: boolean): Segment[] {
    const clean = withoutComments(source);
    if (!shaderlab) return [{ text: clean, offset: 0 }];
    const blocks = regions(source);
    const active = blocks.find(block => block.program && block.start <= offset && offset < block.end);
    if (!active) return [];
    return programSegments(active, blocks, clean);
}

export function shaderProgramScopes(source: string) {
    const blocks = regions(source);
    const clean = withoutComments(source);
    return blocks.filter(block => block.program).map(block => ({block, segments: programSegments(block, blocks, clean)}));
}

function programSegments(active: Region, blocks: Region[], clean: string): Segment[] {
    const parents: Region[] = [];
    for (let parent = active.parent; parent; parent = parent.parent) parents.unshift(parent);
    const sharedName = active.name.startsWith('CG') ? 'CGINCLUDE' : 'HLSLINCLUDE';
    const shared = parents.flatMap(parent =>
        blocks.filter(block => block !== active && block.name === sharedName && block.parent === parent));
    return [active, ...shared]
        .map(block => ({ text: clean.slice(block.start, block.end), offset: block.start }));
}

export function functionOffset(segment: Segment, name: string): number | undefined {
    if (!/^\w+$/.test(name)) return;
    const declaration = new RegExp('\\b' + name + '\\s*\\([^();{}]*\\)\\s*(?::\\s*\\w+\\s*)?\\{', 'g');
    const match = declaration.exec(segment.text.replace(/"(?:\\.|[^"\\\n])*"/g, s => ' '.repeat(s.length)));
    if (match) return segment.offset + match.index;
}
