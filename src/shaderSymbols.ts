import {computeKernels} from './computeKernels';
import {scanHlslFunctionBindings} from './hlslFunctionBindings';
import {hlslStructs} from './hlslMembers';
import {regions, withoutComments, type Region, type Segment} from './shader';
import {shaderOccurrences} from './shaderReferences';

export const shaderSourceSuffix = /\.(?:shader|compute|raytrace|hlsl|hlsli|hlslinc|cginc)$/i;

export interface ShaderSourceSymbol {
    name: string;
    kind: 'shader' | 'pass' | 'property' | 'function' | 'kernel' | 'struct' | 'field' | 'method';
    start: number;
    end: number;
    container?: string;
    parentStart?: number;
    extent?: {start: number; end: number};
}

const quoted = String.raw`"(?:\\.|[^"\\\r\n])*"`;
const properties = new RegExp(String.raw`\b(?<name>[A-Za-z_]\w*)\s*\(\s*${quoted}\s*,\s*(?:Range\s*\([^()]*\)|\w+)\s*\)\s*=|${quoted}`, 'dg');

function containingLabel(block: Region) {
    const labels: string[] = [];
    for (let parent: Region | undefined = block; parent; parent = parent.parent) {
        if (parent.label) labels.unshift(parent.label);
    }
    if (block.program) labels.push(block.name);
    return labels.join(' · ') || undefined;
}

function hlslSymbols(segment: Segment, source: string, excluded: ReadonlySet<string>,
    container?: string, parentStart?: number): ShaderSourceSymbol[] {
    const structs = hlslStructs(segment);
    const symbols: ShaderSourceSymbol[] = [];
    for (const owner of structs) {
        const header = /^struct\s+([A-Za-z_]\w*)/d.exec(source.slice(owner.start, owner.end));
        if (!header?.indices) continue;
        const start = owner.start + header.indices[1][0];
        symbols.push({kind: 'struct', name: owner.type, start, end: start + owner.type.length, container, parentStart,
            extent: {start: owner.start, end: owner.end}});
        for (const field of owner.fields) {
            symbols.push({kind: 'field', name: field.name, start: field.start, end: field.end,
                container: owner.type, parentStart: start});
        }
        for (const method of owner.methods ?? []) {
            const match = /\b([A-Za-z_]\w*)\s*\(/.exec(source.slice(method.start, method.body));
            if (!match || match[1] !== method.name) continue;
            const nameStart = method.start + match.index;
            symbols.push({kind: 'method', name: method.name, start: nameStart, end: nameStart + method.name.length,
                container: owner.type, parentStart: start, extent: {start: method.start, end: method.end}});
        }
    }
    for (const declaration of scanHlslFunctionBindings(segment).declarations) {
        const {name, start, end, definition} = declaration;
        if (!definition || excluded.has(name) || structs.some(owner => owner.start < start && start < owner.end)) continue;
        symbols.push({kind: 'function', name, start, end, container, parentStart,
            extent: {start: definition.start, end: definition.end}});
    }
    return symbols;
}

export function shaderSourceSymbols(source: string, extension: string, blocks?: readonly Region[]): ShaderSourceSymbol[] {
    const clean = withoutComments(source);
    const ext = extension.toLowerCase();
    const symbols: ShaderSourceSymbol[] = [];
    const kernelNames = new Set<string>();

    if (ext === '.shader') {
        symbols.push(...shaderOccurrences(source).declarations);
        for (const block of blocks ?? regions(source)) {
            const text = clean.slice(block.start, block.end);
            const container = containingLabel(block);
            if (block.name === 'Properties' && block.parent?.name === 'Shader') {
                for (const match of text.matchAll(properties)) {
                    const name = match.groups?.name;
                    if (!name) continue;
                    const start = block.start + match.indices!.groups!.name[0];
                    symbols.push({kind: 'property', name, start, end: start + name.length,
                        container, parentStart: block.start});
                }
            } else if (block.program) {
                symbols.push(...hlslSymbols({text, offset: block.start}, clean, kernelNames, container, block.start));
            }
        }
    } else if (shaderSourceSuffix.test(extension)) {
        if (ext === '.compute') {
            for (const {name, offset} of computeKernels(source)) {
                if (kernelNames.has(name) || source.slice(offset, offset + name.length) !== name) continue;
                kernelNames.add(name);
                symbols.push({name, kind: 'kernel', start: offset, end: offset + name.length});
            }
        }
        symbols.push(...hlslSymbols({text: clean, offset: 0}, clean, kernelNames));
    }
    return symbols.sort((left, right) => left.start - right.start || left.end - right.end);
}
