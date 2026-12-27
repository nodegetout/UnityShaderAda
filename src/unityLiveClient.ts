import { constants } from 'node:fs';
import { lstat, open, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import * as path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { isPreviewPng } from './previewPng';

export interface UnityLiveRequest {
    assetPath: string;
    operation: 'inspect' | 'compile' | 'compileCompute' | 'materials' | 'render' | 'meshes' | 'renderMesh' | 'sceneCameras' | 'renderScene';
    passIndex?: number;
    kernel?: string;
    keywords?: string[];
    sourceSha256?: string;
    includeAssetPath?: string;
    includeSha256?: string;
    materialAssetPath?: string;
    materialSha256?: string;
    mesh?: UnityLiveMeshAsset | UnityLiveMeshSelection;
    camera?: UnityLiveCamera;
    cameraId?: string;
}

export interface UnityLiveMeshAsset {
    assetPath: string;
    sha256: string;
}

export type UnityLiveMeshSelection =
    (UnityLiveMeshAsset & {localId?: string; subMeshIndex: number}) |
    {primitive: 'sphere' | 'cube' | 'quad'; subMeshIndex: 0};

export interface UnityLiveMeshInfo {
    name: string;
    localId: string;
    subMeshCount: number;
    isMain?: boolean;
}

export interface UnityLiveCamera {
    azimuth: number;
    elevation: number;
    fieldOfView: number;
}

export const defaultUnityLiveCamera: Readonly<UnityLiveCamera> =
    Object.freeze({azimuth: 25, elevation: 20, fieldOfView: 32});

export interface UnityLiveSceneCamera {
    id: string;
    name: string;
    hierarchyPath: string;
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
    kernel?: string;
    keywords?: string[];
    materials?: UnityLiveMaterial[];
    preview?: UnityLivePreview;
    materialAssetPath?: string;
    materialSha256?: string;
    mesh?: UnityLiveMeshAsset | UnityLiveMeshSelection;
    meshes?: UnityLiveMeshInfo[];
    camera?: UnityLiveCamera;
    cameraId?: string;
    cameras?: UnityLiveSceneCamera[];
    diagnostics?: {file: string; line: number; message: string; severity: 'warning' | 'error'}[];
}

export interface UnityLiveOptions {
    signal?: AbortSignal;
    timeoutMs?: number;
}

const maxBytes = 1024 * 1024;
const maxMeshBytes = 64 * maxBytes;
const maxSceneBytes = 64 * maxBytes;
const maxSceneCameras = 64;
const maxMeshes = 64;
const maxSubMeshes = 256;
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

function isLargeAssetPath(value: unknown, extension: RegExp): value is string {
    if (typeof value !== 'string' || value.length > 1024 || !extension.test(value)) return false;
    const parts = value.split('/');
    return parts[0] === 'Assets' && assetParts(parts) && parts.every(part =>
        !/[. ]$|[<>"|?*\u007f-\u009f]/.test(part) &&
        !/^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³])(?:\.|$)/i.test(part));
}

export function isUnityLiveMeshPath(value: unknown): value is string {
    return isLargeAssetPath(value, /\.(?:asset|fbx|obj|dae)$/i);
}

export function isUnityLiveScenePath(value: unknown): value is string {
    return isLargeAssetPath(value, /\.unity$/i);
}

function sceneOperation(operation: UnityLiveRequest['operation']): boolean {
    return operation === 'sceneCameras' || operation === 'renderScene';
}

function sceneCameraId(value: unknown): value is string {
    return typeof value === 'string' &&
        /^(?:0|[1-9][0-9]{0,5})(?:\/(?:0|[1-9][0-9]{0,5})){0,31}:(?:0|[1-9][0-9]{0,5})$/.test(value);
}

function sceneLabel(value: unknown): value is string {
    return typeof value === 'string' && value.length >= 1 && value.length <= 1024 &&
        !/[\u0000-\u001f\u007f-\u009f]/.test(value);
}

function sceneCameraList(value: unknown): UnityLiveSceneCamera[] {
    if (!Array.isArray(value) || value.length > maxSceneCameras) throw new Error('Invalid Unity bridge scene camera list.');
    const seen = new Set<string>();
    return value.map(entry => {
        if (!record(entry) || !sceneCameraId(entry.id) || !sceneLabel(entry.name) ||
            !sceneLabel(entry.hierarchyPath) || seen.has(entry.id)) throw new Error('Invalid Unity bridge scene camera list.');
        seen.add(entry.id);
        return {id: entry.id, name: entry.name, hierarchyPath: entry.hierarchyPath};
    });
}

function validatedSceneResult(data: Record<string, unknown>, request: UnityLiveRequest):
    Pick<UnityLiveResponse, 'cameraId' | 'cameras'> {
    if (!sceneOperation(request.operation)) return {};
    if (data.cameraId !== undefined && data.cameraId !== '' && !sceneCameraId(data.cameraId))
        throw new Error('Invalid Unity bridge scene camera ID.');
    const cameras = data.cameras === undefined ? undefined : sceneCameraList(data.cameras);
    if (!data.ok) return {};
    if (request.operation === 'sceneCameras') {
        if (!cameras || (data.cameraId !== undefined && data.cameraId !== ''))
            throw new Error('Invalid Unity bridge scene camera list result.');
        return {cameras};
    }
    if (!sceneCameraId(data.cameraId) || data.cameraId !== request.cameraId || cameras?.length)
        throw new Error('Invalid Unity bridge scene camera render result.');
    return {cameraId: data.cameraId};
}

function localId(value: unknown): value is string {
    if (typeof value !== 'string' || !/^(?:0|-?[1-9][0-9]{0,18})$/.test(value)) return false;
    const integer = BigInt(value);
    return integer >= -(1n << 63n) && integer < (1n << 63n);
}

function camera(value: unknown): UnityLiveCamera | undefined {
    const inRange = (number: unknown, min: number, max: number): number is number =>
        typeof number === 'number' && Number.isInteger(number) && number >= min && number <= max;
    if (!record(value) || !inRange(value.azimuth, -180, 180) || !inRange(value.elevation, -85, 85) ||
        !inRange(value.fieldOfView, 15, 90)) return;
    return {azimuth: value.azimuth, elevation: value.elevation, fieldOfView: value.fieldOfView};
}

export function isUnityLiveCamera(value: unknown): value is UnityLiveCamera {
    return camera(value) !== undefined;
}

function meshAsset(value: unknown): UnityLiveMeshAsset | undefined {
    if (!record(value) || !isUnityLiveMeshPath(value.assetPath) ||
        typeof value.sha256 !== 'string' || !hashPattern.test(value.sha256)) return;
    return {assetPath: value.assetPath, sha256: value.sha256};
}

function meshSelection(value: unknown, incoming: boolean): UnityLiveMeshSelection | undefined {
    if (!record(value) || !index(value.subMeshIndex) || value.subMeshIndex >= maxSubMeshes) return;
    if (value.primitive === 'sphere' || value.primitive === 'cube' || value.primitive === 'quad') {
        if (value.subMeshIndex !== 0 || [value.assetPath, value.sha256, value.localId].some(field =>
            field !== undefined && (!incoming || field !== ''))) return;
        return {primitive: value.primitive, subMeshIndex: 0};
    }
    if (value.primitive !== undefined && (!incoming || value.primitive !== '')) return;
    const asset = meshAsset(value);
    const id = value.localId;
    if (!asset || ((incoming || id !== undefined) && !localId(id))) return;
    return {...asset, subMeshIndex: value.subMeshIndex, ...(typeof id === 'string' ? {localId: id} : {})};
}

function meshList(value: unknown): UnityLiveMeshInfo[] {
    if (!Array.isArray(value) || value.length > maxMeshes) throw new Error('Invalid Unity bridge mesh list.');
    const seen = new Set<string>();
    return value.map(entry => {
        if (!record(entry) || typeof entry.name !== 'string' || !entry.name.length || entry.name.length > 1024 ||
            !localId(entry.localId) || !index(entry.subMeshCount) || entry.subMeshCount > maxSubMeshes ||
            (entry.isMain !== undefined && typeof entry.isMain !== 'boolean') ||
            seen.has(entry.localId)) throw new Error('Invalid Unity bridge mesh list.');
        seen.add(entry.localId);
        return {name: entry.name, localId: entry.localId, subMeshCount: entry.subMeshCount,
            ...(entry.isMain !== undefined ? {isMain: entry.isMain} : {})};
    });
}

function validatedMeshRequest(request: UnityLiveRequest): Pick<UnityLiveRequest, 'mesh' | 'camera'> {
    const isList = request.operation === 'meshes';
    const isRender = request.operation === 'renderMesh';
    if (!isList && !isRender) {
        if (request.mesh !== undefined || request.camera !== undefined) throw new Error('Invalid Unity bridge mesh request.');
        return {};
    }
    if (request.sourceSha256 === undefined || request.passIndex !== undefined || !record(request.mesh))
        throw new Error('Invalid Unity bridge mesh request.');
    const allowed = isList ? ['assetPath', 'sha256'] : ['primitive', 'assetPath', 'sha256', 'localId', 'subMeshIndex'];
    if (Object.keys(request.mesh).some(field => !allowed.includes(field)))
        throw new Error('Invalid Unity bridge mesh request.');
    const mesh = isList ? meshAsset(request.mesh) : meshSelection(request.mesh, false);
    if (!mesh || (isList && request.camera !== undefined)) throw new Error('Invalid Unity bridge mesh request.');
    if (isList) return {mesh};
    if (request.camera === undefined) return {mesh, camera: {...defaultUnityLiveCamera}};
    const view = camera(request.camera);
    if (!view || Object.keys(request.camera).some(field => !['azimuth', 'elevation', 'fieldOfView'].includes(field)))
        throw new Error('Invalid Unity bridge mesh camera.');
    return {mesh, camera: view};
}

function validatedMeshResult(data: Record<string, unknown>, request: UnityLiveRequest):
    Pick<UnityLiveResponse, 'mesh' | 'meshes' | 'camera'> {
    if (request.operation !== 'meshes' && request.operation !== 'renderMesh') return {};
    const requested = request.mesh!;
    if (request.operation === 'meshes') {
        const asset = meshAsset(data.mesh);
        if (!asset || !('assetPath' in requested) || asset.assetPath !== requested.assetPath ||
            asset.sha256 !== requested.sha256) throw new Error('Invalid Unity bridge mesh result.');
        return {mesh: asset, meshes: meshList(data.meshes)};
    }
    const selected = meshSelection(data.mesh, true);
    const view = camera(data.camera);
    const expectedCamera = request.camera!;
    if (!selected || !('subMeshIndex' in requested) || selected.subMeshIndex !== requested.subMeshIndex ||
        !view || view.azimuth !== expectedCamera.azimuth || view.elevation !== expectedCamera.elevation ||
        view.fieldOfView !== expectedCamera.fieldOfView) throw new Error('Invalid Unity bridge mesh preview result.');
    if ('primitive' in requested) {
        if (!('primitive' in selected) || selected.primitive !== requested.primitive)
            throw new Error('Invalid Unity bridge mesh preview result.');
    } else if (!('assetPath' in selected) || selected.assetPath !== requested.assetPath ||
        selected.sha256 !== requested.sha256 || (requested.localId !== undefined && selected.localId !== requested.localId)) {
        throw new Error('Invalid Unity bridge mesh preview result.');
    }
    return {mesh: selected, camera: view};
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

function renderPreview(value: unknown, allowRgb: boolean): UnityLivePreview {
    if (!record(value) || value.width !== 128 || value.height !== 128 || typeof value.pngBase64 !== 'string' ||
        !isPreviewPng(value.pngBase64, 128, 128, 128 * 1024, allowRgb ? [2, 6] : [6]))
        throw new Error('Invalid Unity bridge preview image.');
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

async function localLargeAsset(root: string, assetPath: string, kind: 'mesh' | 'scene') {
    const valid = kind === 'mesh' ? isUnityLiveMeshPath(assetPath) : isUnityLiveScenePath(assetPath);
    if (!valid) throw new Error('Invalid Unity ' + kind + ' path.');
    const parts = assetPath.split('/');
    const parent = await childDirectory(root, ...parts.slice(0, -1));
    const filename = path.join(parent, parts.at(-1)!);
    const info = await lstat(filename);
    if (!info.isFile() || info.isSymbolicLink() || info.size > (kind === 'mesh' ? maxMeshBytes : maxSceneBytes) ||
        path.relative(filename, await realpath(filename)) !== '') throw new Error('Unsafe Unity ' + kind + ' asset.');
    return filename;
}

export async function unityLiveMeshHash(root: string, assetPath: string): Promise<string> {
    const file = await localLargeAsset(await realpath(root), assetPath, 'mesh');
    return createHash('sha256').update(await readRegularFile(file, maxMeshBytes)).digest('hex');
}

export async function unityLiveSceneHash(root: string, assetPath: string): Promise<string> {
    const file = await localLargeAsset(await realpath(root), assetPath, 'scene');
    return createHash('sha256').update(await readRegularFile(file, maxSceneBytes)).digest('hex');
}

async function status(directory: string) {
    const data = await readRegularJson(path.join(directory, 'status.json'));
    if (!record(data) || data.protocol !== 1 || typeof data.session !== 'string' ||
        !sessionPattern.test(data.session) || !index(data.time))
        throw new Error('Invalid Unity bridge status.');
    const age = Date.now() - data.time;
    if (age < 0 || age > heartbeatLimitMs) throw new Error('Unity bridge heartbeat is stale or in the future.');
    return {session: data.session, includeCompile: data.includeCompile === true};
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
    if (request.operation === 'compileCompute' && data.ok &&
        (typeof data.compiled !== 'boolean' || data.kernel !== request.kernel || !Array.isArray(diagnostics)))
        throw new Error('Invalid Unity Compute compiler result. Update the UnityShaderAda Live Testing package.');
    const isRender = request.operation === 'render' || request.operation === 'renderMesh';
    if (isRender && data.ok && data.compiled !== true) throw new Error('Invalid Unity bridge render result.');
    if (data.ok && request.materialAssetPath !== undefined &&
        (data.materialAssetPath !== request.materialAssetPath || data.materialSha256 !== request.materialSha256))
        throw new Error('Invalid Unity bridge material result. Check that the UnityShaderAda Live Testing package supports material previews.');
    if (data.ok && request.materialAssetPath === undefined &&
        (data.materialAssetPath || data.materialSha256)) throw new Error('Unexpected material in Unity bridge result.');
    const meshResult = data.ok ? validatedMeshResult(data, request) : {};
    const sceneResult = validatedSceneResult(data, request);
    const preview = (isRender || request.operation === 'renderScene') && data.ok
        ? renderPreview(data.preview, request.operation !== 'render') : undefined;
    return {
        ok: data.ok, error: data.error as string | undefined, assetPath: request.assetPath,
        sourceSha256: data.sourceSha256,
        passes: (passes as UnityLiveResponse['passes'])?.map(({index, name}) => ({index, name})),
        compiled: data.compiled as boolean | undefined,
        ...(request.operation === 'compileCompute' && data.kernel === request.kernel ? {kernel: request.kernel} : {}),
        keywords: data.keywords as string[] | undefined,
        materials: (materials as UnityLiveMaterial[] | undefined)?.map(({name, assetPath, keywords}) =>
            ({name, assetPath, keywords})),
        ...(data.ok && request.materialAssetPath !== undefined
            ? {materialAssetPath: request.materialAssetPath, materialSha256: request.materialSha256} : {}),
        ...meshResult,
        ...sceneResult,
        preview,
        diagnostics: (diagnostics as UnityLiveResponse['diagnostics'])?.map(({file, line, message, severity}) =>
            ({file, line, message, severity}))
    };
}

export async function requestUnityLive(project: string, request: UnityLiveRequest,
    {signal, timeoutMs = 15000}: UnityLiveOptions = {}): Promise<UnityLiveResponse> {
    signal?.throwIfAborted();
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('Invalid Unity bridge timeout.');
    const isScene = sceneOperation(request.operation);
    const isCompute = request.operation === 'compileCompute';
    const sceneCamera = request.cameraId;
    const assets = typeof request.assetPath === 'string' ? request.assetPath.split('/') : [];
    const hasMaterial = request.materialAssetPath !== undefined || request.materialSha256 !== undefined;
    const {includeAssetPath, includeSha256} = request;
    const includeParts = typeof includeAssetPath === 'string' ? includeAssetPath.split('/') : [];
    if ((includeAssetPath !== undefined || includeSha256 !== undefined) &&
        ((request.operation !== 'inspect' && request.operation !== 'compile' && !isCompute) ||
            !includeAssetPath || includeAssetPath.length > 1024 || !/\.(?:hlsl|cginc|hlslinc|hlsli|glslinc)$/i.test(includeAssetPath) ||
            !['Assets', 'Packages'].includes(includeParts[0]) || !assetParts(includeParts) || includeParts.some(part => /[. ]$/.test(part)) ||
            typeof includeSha256 !== 'string' || !hashPattern.test(includeSha256))) throw new Error('Invalid Unity bridge include request.');
    if ((isScene ? !isUnityLiveScenePath(request.assetPath) :
        assets[0] !== 'Assets' || !assetParts(assets) || !(isCompute ? /\.compute$/i : /\.shader$/i).test(request.assetPath)) ||
        !['inspect', 'compile', 'compileCompute', 'materials', 'render', 'meshes', 'renderMesh', 'sceneCameras', 'renderScene'].includes(request.operation) ||
        (request.operation === 'render' && (request.passIndex === undefined || request.sourceSha256 === undefined)) ||
        (hasMaterial && ((request.operation !== 'render' && request.operation !== 'renderMesh') || !isUnityLiveMaterialPath(request.materialAssetPath) ||
            typeof request.materialSha256 !== 'string' || !hashPattern.test(request.materialSha256))) ||
        (request.passIndex !== undefined && !index(request.passIndex)) ||
        (request.keywords !== undefined && !names(request.keywords)) ||
        (request.sourceSha256 !== undefined && !hashPattern.test(request.sourceSha256))) {
        throw new Error('Invalid Unity bridge request.');
    }
    if (isCompute ? typeof request.kernel !== 'string' || !identifier.test(request.kernel) || request.kernel.length > 128 ||
        request.sourceSha256 === undefined || request.passIndex !== undefined || request.keywords !== undefined ||
        hasMaterial || request.mesh !== undefined || request.camera !== undefined : request.kernel !== undefined)
        throw new Error('Invalid Unity bridge Compute request.');
    if ((isScene && (request.sourceSha256 === undefined || request.passIndex !== undefined ||
        request.keywords !== undefined || hasMaterial || request.mesh !== undefined || request.camera !== undefined)) ||
        (request.operation === 'renderScene' ? !sceneCameraId(sceneCamera) : sceneCamera !== undefined))
        throw new Error('Invalid Unity bridge scene request.');
    const meshRequest = validatedMeshRequest(request);
    const root = await realpath(project);
    if (includeAssetPath) {
        const parent = await childDirectory(root, ...includeParts.slice(0, -1));
        if (!(await lstat(path.join(parent, includeParts.at(-1)!))).isFile()) throw new Error('Unsafe shader include.');
    }
    if (isScene) await localLargeAsset(root, request.assetPath, 'scene');
    else {
        const parent = await childDirectory(root, ...assets.slice(0, -1));
        if (!(await lstat(path.join(parent, assets.at(-1)!))).isFile()) throw new Error('Unsafe shader asset.');
    }
    if (request.materialAssetPath) await localMaterial(root, request.materialAssetPath);
    if (meshRequest.mesh && 'assetPath' in meshRequest.mesh) await localLargeAsset(root, meshRequest.mesh.assetPath, 'mesh');
    const parts = ['Temp', 'UnityShaderAda', 'v1'];
    const directory = await childDirectory(root, ...parts);
    const incoming = await childDirectory(root, ...parts, 'requests');
    const outgoing = await childDirectory(root, ...parts, 'responses');
    const {session, includeCompile} = await status(directory);
    if (includeAssetPath && !includeCompile) throw new Error('Update the UnityShaderAda Live Testing package to compile saved includes.');
    signal?.throwIfAborted();
    const id = randomBytes(16).toString('hex');
    const filename = id + '.json';
    const staged = path.join(incoming, id + '.tmp');
    const published = path.join(incoming, filename);
    const reply = path.join(outgoing, filename);
    const deadline = performance.now() + timeoutMs;

    try {
        const {assetPath, operation, passIndex, kernel, keywords, sourceSha256, materialAssetPath, materialSha256} = request;
        await writeFile(staged, JSON.stringify({
            protocol: 1, id, session, assetPath, operation, passIndex, kernel, keywords, sourceSha256, materialAssetPath, materialSha256,
            includeAssetPath, includeSha256, ...meshRequest, cameraId: sceneCamera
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
                if ((await status(directory)).session !== session) throw new Error('Unity bridge session changed.');
                return response(result, id, session, {...request, ...meshRequest, cameraId: sceneCamera});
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
