import { access, readFile, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import * as path from 'node:path';
import { csharpShaderNames, declaresCsharpShaderType } from './csharpShaderNames';
import { csharpShaderProject, matchesCsharpSource } from './csharpShaderProject';
import { isUnityProjectSource, unityProjectFiles } from './shaderCatalog';
import { shaderLabUses, ShaderUse } from './shaderRefactoring';

export interface SourceSnapshot {
    file: string;
    text: string;
    version: number | null;
}

export interface IndexedShaderFile extends SourceSnapshot {
    uses: ShaderUse[];
}

export function shaderUses(file: string, text: string): ShaderUse[] {
    if (/\.shader$/i.test(file)) return shaderLabUses(text);
    if (/\.cs$/i.test(file) && text.includes('Find'))
        return csharpShaderNames(text).map(use => ({kind: 'shader', ...use}));
    return [];
}

export async function indexShaderRefactoring(root: string, editorIncludes: string | undefined,
    drafts: readonly SourceSnapshot[], cancelled: () => boolean, includeCsharp: boolean, unityVersion?: string) {
    const semantic = includeCsharp && unityVersion ? await csharpShaderProject({root, version: unityVersion, drafts}) : undefined;
    const suffix = includeCsharp && !semantic ? /\.(?:shader|cs)$/i : /\.shader$/i;
    const paths = new Set(await unityProjectFiles(root, editorIncludes, suffix));
    const csharpFiles = new Map(semantic?.files.map(file => [file.file, file]));
    for (const file of csharpFiles.keys()) paths.add(file);
    const open = new Map(drafts.map(draft => [draft.file, draft]));
    for (const {file} of drafts) {
        if (suffix.test(file) && isUnityProjectSource(root, file)) paths.add(file);
    }
    const indexes: IndexedShaderFile[] = [];
    let csharpShadow = false;
    let csharpIncomplete = semantic?.failed === true;
    const files = [...paths];
    // Use bounded batches to avoid exhausting file descriptors in large Unity projects.
    for (let start = 0; start < files.length && !cancelled(); start += 24) {
        const results = await Promise.all(files.slice(start, start + 24).map(async file => {
            const snapshot = open.get(file);
            const text = snapshot?.text ?? await readFile(file, 'utf8').catch(() => undefined);
            const csharp = csharpFiles.get(file);
            if (csharp) {
                if (text === undefined || !matchesCsharpSource(csharp, text)) {
                    csharpIncomplete = true;
                    return;
                }
                return {file, text, version: snapshot?.version ?? null,
                    uses: csharp.uses.map((use): ShaderUse => ({kind: 'shader', ...use}))};
            }
            if (text === undefined) return;
            if (/\.cs$/i.test(file) && /\bShader\b/.test(text) && declaresCsharpShaderType(text)) csharpShadow = true;
            const uses = shaderUses(file, text);
            if (uses.length) return {file, text, version: snapshot?.version ?? null, uses};
        }));
        indexes.push(...results.filter(value => value !== undefined));
    }
    return {files: indexes, csharpShadow, csharpIncomplete};
}

export async function canRenameShaderSource(root: string, file: string) {
    if (!isUnityProjectSource(root, file)) return false;
    try {
        const physicalRoot = await realpath(root);
        const physicalFile = await realpath(file).catch(async error => {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
            return path.join(await realpath(path.dirname(file)), path.basename(file));
        });
        if (!isUnityProjectSource(physicalRoot, physicalFile)) return false;
        await access(file, constants.W_OK).catch(async error => {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
            await access(path.dirname(file), constants.W_OK);
        });
        return true;
    } catch {
        return false;
    }
}
