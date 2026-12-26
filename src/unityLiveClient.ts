import { constants } from 'node:fs';
import { lstat, open, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import * as path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { isPreviewPng } from './previewPng';

export interface UnityLiveRequest {
    assetPath: string;
    operation: 'inspect' | 'compile' | 'materials' | 'render';
    passIndex?: number;
    keywords?: string[];
    sourceSha256?: string;
    materialAssetPath?: string;
    materialSha256?: string;
}

export interface UnityLiveMaterial {
    name: string;
    assetPath: string;
    keywords: string[];
}

export interface UnityLivePreview {
    width: number;
    height: number;
    pngBase64: string;
}

export interface UnityLiveResponse {
    ok: boolean;
    error?: string;
    assetPath: string;
    sourceSha256: string;
    passes?: {index: number; name: string}[];
    compiled?: boolean;
    keywords?: string[];
    materials?: UnityLiveMaterial[];
    preview?: UnityLivePreview;
    materialAssetPath?: string;
    materialSha256?: string;
    diagnostics?: {file: string; line: number; message: string; severity: 'warning' | 'error'}[];
}

export interface UnityLiveOptions {
    signal?: AbortSignal;
    timeoutMs?: number;
}

const maxBytes = 1024 * 1024;
const heartbeatLimitMs = 8000;
const hashPattern = /^[a-f0-9]{64}$/;
const sessionPattern = /^[a-f0-9]{32}$/;
const identifier = /^[A-Za-z_]\w*$/;

function absent(error: unknown): boolean {
    return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

function record(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function index(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function assetParts(parts: string[]): boolean {
    return parts.length >= 2 && parts.every(part => part && part !== '.' && part !== '..' && !/[\\:\u0000-\u001f]/.test(part));
}

export function isUnityLiveMaterialPath(value: unknown): value is string {
    if (typeof value !== 'string' || value.length > 1024 || !/\.mat$/i.test(value)) return false;
    const parts = value.split('/');
    return parts[0] === 'Assets' && assetParts(parts) && parts.every(part => !/[. ]$/.test(part));
}

function names(value: unknown): value is string[] {
    return Array.isArray(value) && value.every(word => typeof word === 'string' && identifier.test(word));
}

function material(value: unknown): value is UnityLiveMaterial {
    if (!record(value) || typeof value.name !== 'string' || value.name.length > 1024 ||
        typeof value.assetPath !== 'string' || value.assetPath.length > 1024 || !names(value.keywords)) return false;
    if (!value.assetPath) return true;
    const parts = value.assetPath.split('/');
    return (parts[0] === 'Assets' || parts[0] === 'Packages') && assetParts(parts);
}

function renderPreview(value: unknown): UnityLivePreview {
    if (!record(value) || value.width !== 128 || value.height !== 128 || typeof value.pngBase64 !== 'string' ||
        !isPreviewPng(value.pngBase64, 128, 128, 128 * 1024, true)) throw new Error('Invalid Unity bridge preview image.');
    return {width: value.width, height: value.height, pngBase64: value.pngBase64};
}

async function childDirectory(root: string, ...parts: string[]): Promise<string> {
    let directory = root;
    for (const part of parts) {
        directory = path.join(directory, part);
        const info = await lstat(directory);
        if (!info.isDirectory() || info.isSymbolicLink())
            throw new Error('Unsafe Unity bridge directory: ' + part);
    }
    return directory;
}

async function readRegularFile(file: string, maximum: number): Promise<Buffer> {
    const entry = await lstat(file);
    if (!entry.isFile() || entry.isSymbolicLink()) throw new Error('Unsafe Unity bridge file: ' + path.basename(file));
    const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
        const info = await handle.stat();
        if (!info.isFile() || entry.ino !== info.ino || entry.dev !== info.dev || info.size > maximum)
            throw new Error('Invalid Unity bridge file: ' + path.basename(file));
        const bytes = Buffer.alloc(info.size);
        let length = 0;
        while (length < bytes.length) {
            const { bytesRead } = await handle.read(bytes, length, bytes.length - length, length);
            if (!bytesRead) break;
            length += bytesRead;
        }
        if (length !== info.size || (await handle.stat()).size !== info.size)
            throw new Error('Unity bridge file changed while being read: ' + path.basename(file));
        return bytes;
    } finally {
        await handle.close();
    }
}

async function readRegularJson(file: string): Promise<unknown> {
    return JSON.parse((await readRegularFile(file, maxBytes)).toString('utf8'));
}

async function localMaterial(root: string, assetPath: string) {
    if (!isUnityLiveMaterialPath(assetPath)) throw new Error('Invalid Unity material path.');
    const parts = assetPath.split('/');
    const parent = await childDirectory(root, ...parts.slice(0, -1));
    const filename = path.join(parent, parts.at(-1)!);
    if (!(await lstat(filename)).isFile()) throw new Error('Unsafe Unity material asset.');
    return filename;
}

export async function unityLiveMaterialHash(root: string, assetPath: string) {
    const file = await localMaterial(root, assetPath);
    return createHash('sha256').update(await readRegularFile(file, 4 * maxBytes)).digest('hex');
}

async function status(directory: string): Promise<string> {
    const data = await readRegularJson(path.join(directory, 'status.json'));
    if (!record(data) || data.protocol !== 1 || typeof data.session !== 'string' ||
        !sessionPattern.test(data.session) || !index(data.time))
        throw new Error('Invalid Unity bridge status.');
    const age = Date.now() - data.time;
    if (age < 0 || age > heartbeatLimitMs) throw new Error('Unity bridge heartbeat is stale or in the future.');
    return data.session;
}

function response(data: unknown, id: string, session: string, request: UnityLiveRequest): UnityLiveResponse {
    if (!record(data) || data.protocol !== 1 || data.id !== id || data.session !== session ||
        data.assetPath !== request.assetPath || typeof data.ok !== 'boolean' ||
        typeof data.sourceSha256 !== 'string' ||
        (!hashPattern.test(data.sourceSha256) && (data.ok || data.sourceSha256 !== '')) ||
        (data.ok && request.sourceSha256 !== undefined && data.sourceSha256 !== request.sourceSha256) ||
        (data.error !== undefined && typeof data.error !== 'string') ||
        (data.keywords !== undefined && !names(data.keywords)) ||
        (data.compiled !== undefined && typeof data.compiled !== 'boolean')) {
        throw new Error('Invalid Unity bridge response.');
    }
    const materials = data.materials;
    if ((request.operation === 'materials' && data.ok) || materials !== undefined) {
        if (!Array.isArray(materials) || !materials.every(material)) throw new Error('Invalid Unity bridge material list.');
    }
    const passes = data.passes;
    if (passes !== undefined && (!Array.isArray(passes) || !passes.every(pass =>
        record(pass) && index(pass.index) && typeof pass.name === 'string'))) {
        throw new Error('Invalid Unity bridge pass list.');
    }
    const diagnostics = data.diagnostics;
    if (diagnostics !== undefined && (!Array.isArray(diagnostics) || !diagnostics.every(item =>
        record(item) && typeof item.file === 'string' && index(item.line) &&
        typeof item.message === 'string' && (item.severity === 'warning' || item.severity === 'error')))) {
        throw new Error('Invalid Unity bridge diagnostic list.');
    }
    if (request.operation === 'render' && data.ok && data.compiled !== true) throw new Error('Invalid Unity bridge render result.');
    if (data.ok && request.materialAssetPath !== undefined &&
        (data.materialAssetPath !== request.materialAssetPath || data.materialSha256 !== request.materialSha256))
        throw new Error('Invalid Unity bridge material result. Check that the UnityShaderAda Live Testing package supports material previews.');
    if (data.ok && request.materialAssetPath === undefined &&
        (data.materialAssetPath || data.materialSha256)) throw new Error('Unexpected material in Unity bridge result.');
    const preview = request.operation === 'render' && data.ok ? renderPreview(data.preview) : undefined;
    return {
        ok: data.ok, error: data.error as string | undefined, assetPath: request.assetPath,
        sourceSha256: data.sourceSha256,
        passes: (passes as UnityLiveResponse['passes'])?.map(({index, name}) => ({index, name})),
        compiled: data.compiled as boolean | undefined,
        keywords: data.keywords as string[] | undefined,
        materials: (materials as UnityLiveMaterial[] | undefined)?.map(({name, assetPath, keywords}) =>
            ({name, assetPath, keywords})),
        ...(data.ok && request.materialAssetPath !== undefined
            ? {materialAssetPath: request.materialAssetPath, materialSha256: request.materialSha256} : {}),
        preview,
        diagnostics: (diagnostics as UnityLiveResponse['diagnostics'])?.map(({file, line, message, severity}) =>
            ({file, line, message, severity}))
    };
}

export async function requestUnityLive(project: string, request: UnityLiveRequest,
    {signal, timeoutMs = 15000}: UnityLiveOptions = {}): Promise<UnityLiveResponse> {
    signal?.throwIfAborted();
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('Invalid Unity bridge timeout.');
    const assets = request.assetPath.split('/');
    const hasMaterial = request.materialAssetPath !== undefined || request.materialSha256 !== undefined;
    if (assets[0] !== 'Assets' || !assetParts(assets) || !/\.shader$/i.test(request.assetPath) ||
        !['inspect', 'compile', 'materials', 'render'].includes(request.operation) ||
        (request.operation === 'render' && (request.passIndex === undefined || request.sourceSha256 === undefined)) ||
        (hasMaterial && (request.operation !== 'render' || !isUnityLiveMaterialPath(request.materialAssetPath) ||
            typeof request.materialSha256 !== 'string' || !hashPattern.test(request.materialSha256))) ||
        (request.passIndex !== undefined && !index(request.passIndex)) ||
        (request.keywords !== undefined && !names(request.keywords)) ||
        (request.sourceSha256 !== undefined && !hashPattern.test(request.sourceSha256))) {
        throw new Error('Invalid Unity bridge request.');
    }
    const root = await realpath(project);
    const parent = await childDirectory(root, ...assets.slice(0, -1));
    if (!(await lstat(path.join(parent, assets.at(-1)!))).isFile()) throw new Error('Unsafe shader asset.');
    if (request.materialAssetPath) await localMaterial(root, request.materialAssetPath);
    const parts = ['Temp', 'UnityShaderAda', 'v1'];
    const directory = await childDirectory(root, ...parts);
    const incoming = await childDirectory(root, ...parts, 'requests');
    const outgoing = await childDirectory(root, ...parts, 'responses');
    const session = await status(directory);
    signal?.throwIfAborted();
    const id = randomBytes(16).toString('hex');
    const filename = id + '.json';
    const staged = path.join(incoming, id + '.tmp');
    const published = path.join(incoming, filename);
    const reply = path.join(outgoing, filename);
    const deadline = performance.now() + timeoutMs;

    try {
        const {assetPath, operation, passIndex, keywords, sourceSha256, materialAssetPath, materialSha256} = request;
        await writeFile(staged, JSON.stringify({
            protocol: 1, id, session, assetPath, operation, passIndex, keywords, sourceSha256, materialAssetPath, materialSha256
        }), {flag: 'wx', mode: 0o600});
        await childDirectory(root, ...parts, 'requests');
        signal?.throwIfAborted();
        await rename(staged, published);
        while (performance.now() < deadline) {
            signal?.throwIfAborted();
            await childDirectory(root, ...parts, 'responses');
            const result = await readRegularJson(reply).catch(error => {
                if (!absent(error)) throw error;
            });
            if (result !== undefined) {
                await childDirectory(root, ...parts);
                if (await status(directory) !== session) throw new Error('Unity bridge session changed.');
                return response(result, id, session, request);
            }
            await sleep(Math.min(50, Math.max(0, deadline - performance.now())), undefined, {signal});
        }
        throw new Error('Unity bridge request timed out.');
    } finally {
        // Only clean up this request's randomly named files, and recheck their parents.
        if (await childDirectory(root, ...parts, 'requests').catch(() => undefined)) {
            await unlink(staged).catch(() => undefined);
            await unlink(published).catch(() => undefined);
        }
        if (await childDirectory(root, ...parts, 'responses').catch(() => undefined))
            await unlink(reply).catch(() => undefined);
    }
}
