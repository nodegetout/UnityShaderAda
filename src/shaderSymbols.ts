import {computeKernels} from './computeKernels';
import {scanHlslFunctionBindings} from './hlslFunctionBindings';
import {hlslStructs} from './hlslMembers';
import {hlslNamespaceAt, hlslNamespaceScopes} from './hlslNamespaces';
import {regions, withoutComments, type Region, type Segment} from './shader';
import {shaderOccurrences} from './shaderReferences';
import {hlslGlobalDeclarations} from './sourceSymbols';

export const shaderSourceSuffix = /\.(?:shader|compute|raytrace|hlsl|hlsli|hlslinc|cginc)$/i;

export interface ShaderSourceSymbol {
    name: string;
    kind: 'shader' | 'pass' | 'property' | 'function' | 'kernel' | 'namespace' | 'typedef' | 'struct' | 'field' | 'method';
    start: number;
    end: number;
    container?: string;
    detail?: string;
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
    const scopes = hlslNamespaceScopes(segment);
    const scopeContainer = (path: string) => path ? (container ? container + ' · ' + path : path) : container;
    const structRanges: {start: number; end: number}[] = [];
    const symbols: ShaderSourceSymbol[] = [];
    for (const scope of scopes) {
        const declaration = scope.declaration;
        if (declaration) {
            const separator = scope.path.lastIndexOf('::');
            symbols.push({...declaration, kind: 'namespace', container: scopeContainer(separator < 0 ? '' : scope.path.slice(0, separator)),
                parentStart: declaration.parentStart ?? parentStart});
        }
        const ownerStart = declaration?.start ?? parentStart;
        const ownerContainer = scopeContainer(scope.path);
        if (/\btypedef\b/.test(scope.segment.text)) {
            for (const {name, start, end, typeDeclaration, detail} of hlslGlobalDeclarations(scope.segment)) {
                if (typeDeclaration?.kind !== 'alias' || source[typeDeclaration.end - 1] !== ';') continue;
                symbols.push({kind: 'typedef', name, start, end, container: ownerContainer, parentStart: ownerStart,
                    extent: {start: typeDeclaration.start, end: typeDeclaration.end}, detail});
            }
        }
        for (const owner of hlslStructs(scope.segment)) {
            const header = /^struct\s+([A-Za-z_]\w*)/d.exec(source.slice(owner.start, owner.end));
            if (!header?.indices) continue;
            const start = owner.start + header.indices[1][0];
            const extent = {start: owner.start, end: owner.end};
            structRanges.push(extent);
            symbols.push({kind: 'struct', name: owner.type, start, end: start + owner.type.length,
                container: ownerContainer, parentStart: ownerStart, extent});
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
    }
    for (const declaration of scanHlslFunctionBindings(segment).declarations) {
        const {name, start, end, definition} = declaration;
        const scope = hlslNamespaceAt(scopes, start);
        if (!definition || (!scope.declaration && excluded.has(name)) || structRanges.some(owner => owner.start < start && start < owner.end)) continue;
        symbols.push({kind: 'function', name, start, end, container: scopeContainer(scope.path), parentStart: scope.declaration?.start ?? parentStart,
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
                const marker = block.name.startsWith('CG') ? 'ENDCG' : 'ENDHLSL';
                const end = text.endsWith(marker) ? block.end - marker.length : block.end;
                const start = block.start + block.name.length;
                symbols.push(...hlslSymbols({text: clean.slice(start, end), offset: start}, clean, kernelNames, container, block.start));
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
