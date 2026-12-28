import { Region, withoutComments } from './shader';
import { isShaderLabRenderStateCommand } from './shaderLabDocumentation';

interface RenderStateSymbol {
    name: string;
    start: number;
    selectionEnd: number;
    end: number;
    parent: Region;
}

const otherCommands = new Set(['Name', 'LOD', 'UsePass', 'GrabPass', 'Tags', 'SetTexture', 'Material', 'Fog',
    'Lighting', 'SeparateSpecular', 'Color', 'ColorMaterial', 'BindChannels', 'Conservative', 'PackageRequirements']);

export function shaderLabRenderStateSymbols(source: string, blocks: readonly Region[]): RenderStateSymbol[] {
    const clean = withoutComments(source);
    const childrenByParent = new Map<Region, Region[]>();
    for (const block of blocks) {
        if (!block.parent) continue;
        const children = childrenByParent.get(block.parent) ?? [];
        children.push(block);
        childrenByParent.set(block.parent, children);
    }

    const symbols: RenderStateSymbol[] = [];
    for (const block of blocks) {
        if (block.name !== 'Pass' && block.name !== 'SubShader' && block.name !== 'Stencil') continue;
        const children = childrenByParent.get(block) ?? [];
        const tokens = /"(?:\\.|[^"\\\r\n])*"|\[[^\]\r\n]*\]|\w+|[^\s]/g;
        tokens.lastIndex = block.start;
        let depth = 0;
        let childIndex = 0;
        let current: RenderStateSymbol | undefined;
        for (let token = tokens.exec(clean); token && token.index < block.end; token = tokens.exec(clean)) {
            const start = token.index;
            const name = token[0];
            const child = children[childIndex];
            if (child && child.start <= start) {
                // Nested ShaderLab blocks and embedded programs have their own ranges.
                tokens.lastIndex = Math.max(tokens.lastIndex, child.end);
                childIndex++;
                current = undefined;
                continue;
            }
            if (name === '{' || name === '}') {
                depth += name === '{' ? 1 : -1;
                current = undefined;
            } else if (depth === 1) {
                if (isShaderLabRenderStateCommand(name, block.name === 'Stencil')) {
                    current = {name, start, selectionEnd: tokens.lastIndex, end: tokens.lastIndex, parent: block};
                    symbols.push(current);
                } else if (current && !otherCommands.has(name) && name !== ';' && !/[\r\n]/.test(clean.slice(current.end, start))) {
                    current.end = tokens.lastIndex;
                } else {
                    current = undefined;
                }
            }
        }
    }
    return symbols;
}
