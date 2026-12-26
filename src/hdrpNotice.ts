import { realpath } from 'node:fs/promises';
import { readPipelineConfiguration } from './pipeline';

export const hdrpDeprecatedNotification = 'unityShaderAda/hdrpDeprecated';

export function createHdrpDeprecationNotifier(notify: (projectRoot: string) => void) {
    const notified = new Set<string>();
    const checking = new Set<string>();

    return async (projectRoot: string, version?: string, editorIncludes?: string): Promise<void> => {
        if (!version || !/^(?:7|7000)\./.test(version)) return;
        const root = await realpath(projectRoot).catch(() => projectRoot);
        if (notified.has(root) || checking.has(root)) return;
        checking.add(root);
        try {
            const configuration = await readPipelineConfiguration(root, editorIncludes);
            if (configuration.hasHdrp) {
                notify(root);
                notified.add(root);
            }
        } finally {
            checking.delete(root);
        }
    };
}
