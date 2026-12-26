import { readdir, readFile } from 'node:fs/promises';
import * as path from 'node:path';
import { packageRoot, resolvedPackageNames } from './includes';
import { ShaderDeclaration, shaderReferences } from './shaderReferences';

export interface LocatedShader extends ShaderDeclaration {
    file: string;
}

async function shaderFiles(directories: string[]): Promise<string[]> {
    const pending = [...new Set(directories)];
    const files: string[] = [];
    while (pending.length) {
        const dir = pending.pop()!;
        for (const entry of await readdir(dir, {withFileTypes: true}).catch(() => [])) {
            const file = path.join(dir, entry.name);
            if (entry.isDirectory()) pending.push(file);
            if (entry.isFile() && /\.shader$/i.test(entry.name)) files.push(file);
        }
    }
    return [...new Set(files)].sort();
}

function declarations(file: string, source: string): LocatedShader[] {
    return shaderReferences(source).declarations.map(declaration => ({...declaration, file}));
}

const indexes = new Map<string, {expires: number; data: Promise<Map<string, LocatedShader[]>>}>();
const refreshAfter = 30_000;

async function diskIndex(root: string, editorIncludes?: string) {
    const names = await resolvedPackageNames(root, '', editorIncludes);
    const packages = await Promise.all(names.map(name => packageRoot(root, name, editorIncludes)));
    const files = await shaderFiles([path.join(root, 'Assets'), ...packages.filter(value => value !== undefined)]);
    const result = new Map<string, LocatedShader[]>();
    for (const file of files) {
        const source = await readFile(file, 'utf8').catch(() => undefined);
        if (source !== undefined) result.set(file, declarations(file, source));
    }
    return result;
}

export function invalidateShaderCatalog() {
    indexes.clear();
}

export async function shaderCatalog(root: string, editorIncludes: string | undefined,
    open: Iterable<{file: string; source: string}>): Promise<LocatedShader[]> {
    const key = root + '\0' + (editorIncludes ?? '');
    let cached = indexes.get(key);
    if (!cached || cached.expires <= Date.now()) {
        cached = {expires: Date.now() + refreshAfter, data: diskIndex(root, editorIncludes)};
        indexes.set(key, cached);
    }
    const files = new Map(await cached.data);
    for (const {file, source} of open) {
        const relative = path.relative(root, file);
        const inSources = /^(Assets|Packages)[\\/]/.test(relative);
        if (files.has(file) || inSources) files.set(file, declarations(file, source));
    }
    return [...files.values()].flat();
}
