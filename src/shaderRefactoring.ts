import { shaderOccurrences } from './shaderReferences';
import type {CsharpShaderNamePart} from './csharpShaderNames';

export interface ShaderIdentity {
    kind: 'shader' | 'pass';
    name: string;
}

export interface ShaderUse extends ShaderIdentity {
    start: number;
    end: number;
    declaration?: true;
    style: 'shaderlab' | 'regular' | 'verbatim';
    parts?: CsharpShaderNamePart[];
}

export function shaderLabUses(source: string): ShaderUse[] {
    const {declarations, references} = shaderOccurrences(source);
    const uses: ShaderUse[] = declarations.map(declaration => ({
        ...declaration, declaration: true, style: 'shaderlab'
    }));
    for (const {kind, name, start, end} of references) {
        if (kind === 'fallback') {
            uses.push({kind: 'shader', name, start, end, style: 'shaderlab'});
            continue;
        }
        const separator = source.slice(start, end).lastIndexOf('/');
        if (separator <= 0 || separator === end - start - 1) continue;
        uses.push({kind: 'shader', name: name.slice(0, name.lastIndexOf('/')), start, end: start + separator, style: 'shaderlab'});
        uses.push({kind: 'pass', name, start: start + separator + 1, end, style: 'shaderlab'});
    }
    return uses;
}

export function sameShaderIdentity(first: ShaderIdentity, second: ShaderIdentity) {
    return first.kind === second.kind && first.name === second.name;
}

export function shaderUseAt(uses: readonly ShaderUse[], offset: number) {
    return uses.find(use => (use.parts ?? [use]).some(part => part.start <= offset && offset <= part.end));
}

export function renamedIdentity(current: ShaderIdentity, newName: string): ShaderIdentity | undefined {
    if (newName.trim() !== newName || !newName || /["\\\p{Cc}]/u.test(newName)) return;
    const components = newName.split('/');
    if (components.some(component => !component) || (current.kind === 'pass' && components.length !== 1)) return;
    return {kind: current.kind, name: current.kind === 'shader' ? newName
        : current.name.slice(0, current.name.lastIndexOf('/') + 1) + newName.toUpperCase()};
}
