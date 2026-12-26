import * as path from 'node:path';
import { homedir } from 'node:os';
import { readFile, stat } from 'node:fs/promises';

const editorVersion = /^[0-9]+\.[0-9]+\.[0-9]+[\w.-]*$/;

async function findIncludes(data: string): Promise<string | undefined> {
    for (const folder of [path.join(data, 'Resources', 'CGIncludes'), path.join(data, 'CGIncludes')]) {
        if (await stat(folder).then(info => info.isDirectory(), () => false)) return folder;
    }
}

export async function macEditorIncludes(version: string,
    registry = path.join(homedir(), 'Library/Application Support/UnityHub/editors-v2.json'),
    standardRoot = '/Applications/Unity/Hub/Editor'): Promise<string | undefined> {
    if (!editorVersion.test(version)) return;
    const apps = [path.join(standardRoot, version, 'Unity.app')];
    try {
        const hub = JSON.parse(await readFile(registry, 'utf8'));
        for (const entry of hub.data ?? []) {
            if (entry.version === version && Array.isArray(entry.location)) {
                apps.push(...entry.location.filter((p: unknown) => typeof p === 'string' && path.isAbsolute(p)));
            }
        }
    } catch {
        // Hub may be absent or its registry unavailable. Standard installations still work.
    }
    for (const app of apps) {
        const folder = await findIncludes(path.join(app, 'Contents'));
        if (folder) return folder;
    }
}

export async function windowsEditorIncludes(version: string,
    editorRoot = path.join(process.env.ProgramFiles || 'C:/Program Files', 'Unity', 'Hub', 'Editor')) {
    if (!editorVersion.test(version)) return;
    return findIncludes(path.join(editorRoot, version, 'Editor', 'Data'));
}
