import * as path from 'node:path';
import type {UnityLiveSceneCamera} from './unityLiveClient';

export interface LivePreviewSource {
    shaderPath?: string;
    scenePath?: string;
    projectRoot: string;
    materialPath?: string;
    meshPath?: string;
}

export interface SavedShaderSource {
    filePath: string;
    /** Nearest Unity root to the saved file, when resolved by the caller. */
    projectRoot?: string;
}

const includeExtensions = new Set(['.cginc', '.hlsl', '.hlsli', '.hlslinc']);

/** Decide whether a save affects an existing preview. The caller schedules the refresh. */
export function shouldRefreshLivePreview(preview: LivePreviewSource, saved: SavedShaderSource,
    platform: NodeJS.Platform = process.platform): boolean {
    const windows = platform === 'win32';
    const paths = windows ? path.win32 : path.posix;

    function absolute(value: string): string | undefined {
        if (!paths.isAbsolute(value) || value.includes('\0')) return;
        // On Windows a single initial separator is relative to the current drive.
        if (windows && !/^(?:[a-z]:[\\/]|[\\/]{2}[^\\/])/i.test(value)) return;
        const normalized = paths.resolve(value);
        return windows ? normalized.toLowerCase() : normalized;
    }

    function inside(root: string, filename: string): boolean {
        const relative = paths.relative(root, filename);
        return relative !== '' && relative !== '..' && !relative.startsWith('..' + paths.sep)
            && !paths.isAbsolute(relative);
    }

    const root = absolute(preview.projectRoot);
    const file = absolute(saved.filePath);
    const owner = saved.projectRoot === undefined ? undefined : absolute(saved.projectRoot);
    if (!root || !file) return false;
    if (saved.projectRoot !== undefined && owner !== root) return false;

    if (preview.scenePath) {
        const scene = absolute(preview.scenePath);
        const extension = paths.extname(file).toLowerCase();
        return Boolean(scene && paths.extname(scene).toLowerCase() === '.unity' && inside(root, scene) &&
            owner === root && inside(root, file) && (scene === file || extension === '.shader' || includeExtensions.has(extension)));
    }
    const shader = preview.shaderPath && absolute(preview.shaderPath);
    if (!shader || paths.extname(shader).toLowerCase() !== '.shader' || !inside(root, shader)) return false;
    if (file === shader) return true;
    if (preview.materialPath && owner === root && file === absolute(preview.materialPath) &&
        paths.extname(file).toLowerCase() === '.mat' && inside(root, file)) return true;
    if (preview.meshPath && owner === root && file === absolute(preview.meshPath) &&
        /\.(?:asset|fbx|obj|dae)$/i.test(file) && inside(root, file)) return true;
    return owner === root && includeExtensions.has(paths.extname(file).toLowerCase()) && inside(root, file);
}

/** IDs use saved sibling order. After a save, only reuse an unambiguous camera path. */
export function matchSavedSceneCamera(cameras: readonly UnityLiveSceneCamera[], previous: UnityLiveSceneCamera, sameSource: boolean) {
    const matches = cameras.filter(camera => camera.name === previous.name && camera.hierarchyPath === previous.hierarchyPath);
    return sameSource ? matches.find(camera => camera.id === previous.id) : matches.length === 1 ? matches[0] : undefined;
}
