import * as path from 'node:path';
import { homedir } from 'node:os';
import { readFile, stat } from 'node:fs/promises';

export async function macEditorIncludes(version: string,
    registry = path.join(homedir(), 'Library/Application Support/UnityHub/editors-v2.json'),
    standardRoot = '/Applications/Unity/Hub/Editor'): Promise<string | undefined> {
    if (!/^[0-9]+\.[0-9]+\.[0-9]+[\w.-]*$/.test(version)) return;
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
        for (const suffix of ['Contents/Resources/CGIncludes', 'Contents/CGIncludes']) {
            const folder = path.join(app, suffix);
            if (await stat(folder).then(info => info.isDirectory(), () => false)) return folder;
        }
    }
}
