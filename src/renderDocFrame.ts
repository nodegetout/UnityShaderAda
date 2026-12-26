import {isPreviewPng} from './previewPng';

const maximumActionCount = 100_000;
const maximumDepth = 1024;
const maximumTextureCount = 512;
const uint32 = 0xffffffff;
const stages = ['Vertex', 'Hull', 'Domain', 'Geometry', 'Pixel', 'Compute', 'Task', 'Mesh',
    'RayGen', 'Intersection', 'AnyHit', 'ClosestHit', 'Miss', 'Callable'] as const;
const textureUsages = ['read-only', 'read-write', 'color-target', 'depth-target'] as const;

type ShaderStage = typeof stages[number];
type TextureUsage = typeof textureUsages[number];

export interface RenderDocCapture {
    graphicsApi: string;
    actionCount: number;
}

export interface RenderDocAction {
    readonly eventId: number;
    readonly actionId: number;
    readonly parentEventId: number | null;
    readonly depth: number;
    readonly name: string;
    readonly flags: string;
    readonly indexCount: number;
    readonly instanceCount: number;
}

export interface RenderDocActionPage {
    actions: RenderDocAction[];
    total: number;
    nextOffset: number | null;
}

export interface RenderDocActionFilter {
    readonly query: string;
    readonly drawsOnly: boolean;
    readonly shaderQuery: string;
}

export interface RenderDocFilteredActionPage extends RenderDocActionPage, RenderDocActionFilter {
    readonly matchCount: number;
}

interface PipelineStage {
    stage: ShaderStage;
    resourceId: string;
    name: string;
    entryPoint: string;
}

export interface BoundTexture {
    usage: TextureUsage;
    stage: ShaderStage | null;
    slot: number;
    arrayElement: number | null;
    resourceId: string;
    name: string;
    width: number;
    height: number;
    depth: number;
    mips: number;
    arraySize: number;
    format: string;
}

export interface RenderDocEventDetails {
    eventId: number;
    pipeline: {
        graphicsApi: string;
        topology: string;
        stages: PipelineStage[];
    };
    textures: BoundTexture[];
    truncated: boolean;
}

export interface RenderDocTextureSelection {
    mip?: number;
    slice?: number;
}

export interface RenderDocTexturePreview {
    eventId: number;
    resourceId: string;
    mip: number;
    slice: number;
    width: number;
    height: number;
    outputAttachment: boolean;
    pngBase64: string;
}

function invalid(field: string): never {
    throw new Error('Invalid RenderDoc replay data: ' + field + '.');
}

function object(value: unknown, field: string): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid(field);
    return value as Record<string, unknown>;
}

function integer(value: unknown, field: string, lower = 0, upper = uint32): number {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < lower || value > upper)
        return invalid(field);
    return value;
}

function string(value: unknown, field: string, max: number, allowEmpty = false): string {
    // The adapter measures labels in Python Unicode code points.
    if (typeof value !== 'string' || value.length > 2 * max || [...value].length > max ||
        /[\u0000-\u001f\u007f-\u009f]/u.test(value) || (!allowEmpty && !value.trim())) return invalid(field);
    return value;
}

function array(value: unknown, field: string, max: number): unknown[] {
    if (!Array.isArray(value) || value.length > max) return invalid(field);
    return value;
}

function member<T extends string>(value: unknown, field: string, choices: readonly T[]): T {
    if (typeof value !== 'string' || !choices.some(choice => choice === value)) return invalid(field);
    return value as T;
}

function action(value: unknown): RenderDocAction {
    const row = object(value, 'action');
    return {
        eventId: integer(row.eventId, 'action.eventId'),
        actionId: integer(row.actionId, 'action.actionId'),
        parentEventId: row.parentEventId === null ? null : integer(row.parentEventId, 'action.parentEventId'),
        depth: integer(row.depth, 'action.depth', 0, maximumDepth),
        name: string(row.name, 'action.name', 512, true),
        flags: string(row.flags, 'action.flags', 256),
        indexCount: integer(row.indexCount, 'action.indexCount'),
        instanceCount: integer(row.instanceCount, 'action.instanceCount')
    };
}

export function readCapture(value: unknown): RenderDocCapture {
    const data = object(value, 'capture');
    return {
        graphicsApi: string(data.graphicsApi, 'capture.graphicsApi', 256),
        actionCount: integer(data.actionCount, 'capture.actionCount', 0, maximumActionCount)
    };
}

export function readActionPage(value: unknown, offset: number, expectedTotal: number, limit = 250): RenderDocActionPage {
    integer(limit, 'limit', 1, 250);
    integer(expectedTotal, 'expected total', 0, maximumActionCount);
    integer(offset, 'offset', 0, expectedTotal);
    const data = object(value, 'action page');
    const total = integer(data.total, 'page.total', expectedTotal, expectedTotal);
    const end = Math.min(offset + limit, total);
    const rows = array(data.actions, 'page.actions', limit);
    if (rows.length !== end - offset) return invalid('page.actions length');
    const nextOffset = end < total ? end : null;
    if (data.nextOffset !== nextOffset) return invalid('page.nextOffset');
    return {actions: Array.from(rows, action), total, nextOffset};
}

// Pre-order groups can span pages. Validate the entire new page before mutating
// the collection, so callers can retry a failed page without re-opening a capture.
export class RenderDocActionPages {
    private readonly actions: RenderDocAction[] = [];
    private readonly events = new Set<number>();
    private readonly ancestors: number[] = [];
    private offset: number | null = 0;

    constructor(private readonly expectedTotal: number) {
        integer(expectedTotal, 'expected total', 0, maximumActionCount);
    }

    get rows(): readonly RenderDocAction[] { return this.actions; }
    get nextOffset(): number | null { return this.offset; }

    append(value: unknown, limit = 250): RenderDocActionPage {
        if (this.offset === null) return invalid('page after the end of the action tree');
        const page = readActionPage(value, this.offset, this.expectedTotal, limit);
        const ancestors = [...this.ancestors];
        const newEvents = new Set<number>();
        for (const row of page.actions) {
            if (this.events.has(row.eventId) || newEvents.has(row.eventId)) return invalid('duplicate action.eventId');
            if (row.depth > ancestors.length) return invalid('action depth exceeds its ancestry');
            const parent = row.depth === 0 ? null : ancestors[row.depth - 1];
            if (row.parentEventId !== parent) return invalid('action.parentEventId does not match its depth');
            ancestors.length = row.depth;
            ancestors.push(row.eventId);
            newEvents.add(row.eventId);
        }
        this.ancestors.splice(0, this.ancestors.length, ...ancestors);
        for (const id of newEvents) this.events.add(id);
        this.actions.push(...page.actions);
        this.offset = page.nextOffset;
        return page;
    }
}

const filteredPageFields = ['query', 'drawsOnly', 'shaderQuery', 'actions', 'total', 'matchCount', 'nextOffset'] as const;

export function renderDocActionFilter(filter: RenderDocActionFilter): RenderDocActionFilter {
    const query = string(filter.query, 'filter.query', 256, true);
    const shaderQuery = string(filter.shaderQuery, 'filter.shaderQuery', 256, true);
    if (typeof filter.drawsOnly !== 'boolean') return invalid('filter.drawsOnly');
    // After control characters are excluded, Unicode White_Space matches Python's strip().
    const surround = /^\p{White_Space}+|\p{White_Space}+$/gu;
    return Object.freeze({query: query.replace(surround, ''), shaderQuery: shaderQuery.replace(surround, ''),
        drawsOnly: filter.drawsOnly});
}

export function readShaderIndexProgress(value: unknown, total: number, previous: number): number {
    const data = object(value, 'shader index progress');
    if (data.total !== total) return invalid('shader index total');
    return integer(data.indexed, 'shader index cursor', Math.min(previous + 1, total), total);
}

export class RenderDocFilterPages {
    readonly filter: RenderDocActionFilter;
    private accepted?: {pages: RenderDocActionPages; total: number; matchCount: number};

    constructor(private readonly captureActionCount: number, filter: RenderDocActionFilter) {
        integer(captureActionCount, 'capture.actionCount', 0, maximumActionCount);
        this.filter = renderDocActionFilter(filter);
    }

    get rows(): readonly RenderDocAction[] { return this.accepted?.pages.rows ?? []; }
    get nextOffset(): number | null { return this.accepted ? this.accepted.pages.nextOffset : 0; }
    get total(): number | undefined { return this.accepted?.total; }
    get matchCount(): number | undefined { return this.accepted?.matchCount; }

    append(value: unknown, limit = 250): RenderDocFilteredActionPage {
        const data = object(value, 'filtered action page');
        if (Object.getPrototypeOf(data) !== Object.prototype ||
            Object.keys(data).length !== filteredPageFields.length ||
            !filteredPageFields.every(field => Object.hasOwn(data, field))) return invalid('filtered action page');
        if (data.query !== this.filter.query || data.drawsOnly !== this.filter.drawsOnly ||
            data.shaderQuery !== this.filter.shaderQuery) return invalid('page filter');
        const total = integer(data.total, 'filtered page.total', 0, this.captureActionCount);
        const matchCount = integer(data.matchCount, 'filtered page.matchCount', total ? 1 : 0, total);
        if (this.accepted && (this.accepted.total !== total || this.accepted.matchCount !== matchCount))
            return invalid('filtered page counts changed');

        const pages = this.accepted?.pages ?? new RenderDocActionPages(total);
        const page = pages.append(data, limit);
        this.accepted ??= {pages, total, matchCount};
        return {...page, ...this.filter, matchCount};
    }
}

function texture(value: unknown, activeStages: ReadonlySet<ShaderStage>): BoundTexture {
    const entry = object(value, 'texture');
    const usage = member(entry.usage, 'texture.usage', textureUsages);
    const shaderBinding = usage === 'read-only' || usage === 'read-write';
    const stage = shaderBinding ? member(entry.stage, 'texture.stage', stages) : null;
    const arrayElement = shaderBinding ? integer(entry.arrayElement, 'texture.arrayElement') : null;
    if (stage !== null && !activeStages.has(stage)) return invalid('texture.stage is not bound');
    if (entry.stage !== stage || entry.arrayElement !== arrayElement) return invalid('texture binding kind');
    const slot = integer(entry.slot, 'texture.slot');
    if (usage === 'depth-target' && slot !== 0) return invalid('depth target slot');

    return {
        usage, stage, slot, arrayElement,
        resourceId: string(entry.resourceId, 'texture.resourceId', 256),
        name: string(entry.name, 'texture.name', 256, true),
        width: integer(entry.width, 'texture.width', 1),
        height: integer(entry.height, 'texture.height', 1),
        depth: integer(entry.depth, 'texture.depth', 1),
        mips: integer(entry.mips, 'texture.mips', 1),
        arraySize: integer(entry.arraySize, 'texture.arraySize', 1),
        format: string(entry.format, 'texture.format', 256, true)
    };
}

export function readEventDetails(value: unknown, eventId: number): RenderDocEventDetails {
    integer(eventId, 'requested eventId', 1);
    const data = object(value, 'event details');
    if (data.eventId !== eventId) return invalid('eventId does not match the selected action');
    const pipeline = object(data.pipeline, 'pipeline');
    const activeStages = new Set<ShaderStage>();
    const rows = Array.from(array(pipeline.stages, 'pipeline.stages', stages.length), item => {
        const entry = object(item, 'pipeline stage');
        const stage = member(entry.stage, 'pipeline stage.stage', stages);
        if (activeStages.has(stage)) return invalid('duplicate pipeline stage');
        activeStages.add(stage);
        return {stage, resourceId: string(entry.resourceId, 'pipeline stage.resourceId', 256),
            name: string(entry.name, 'pipeline stage.name', 256, true),
            entryPoint: string(entry.entryPoint, 'pipeline stage.entryPoint', 256, true)};
    });
    const textures = Array.from(array(data.textures, 'textures', maximumTextureCount), item => texture(item, activeStages));
    if (typeof data.truncated !== 'boolean' || (data.truncated && textures.length !== maximumTextureCount))
        return invalid('truncated');

    return {
        eventId,
        pipeline: {graphicsApi: string(pipeline.graphicsApi, 'pipeline.graphicsApi', 256),
            topology: string(pipeline.topology, 'pipeline.topology', 256), stages: rows},
        textures,
        truncated: data.truncated
    };
}

export function renderDocPreviewMip(texture: BoundTexture, mip: number) {
    const width = Math.max(1, Math.floor(texture.width / 2 ** mip));
    const height = Math.max(1, Math.floor(texture.height / 2 ** mip));
    return texture.depth === 1 && width <= 1024 && height <= 1024 && width * height <= 512 * 512;
}

export function readTexturePreview(value: unknown, eventId: number, texture: BoundTexture,
    selection: RenderDocTextureSelection = {}): RenderDocTexturePreview {
    const data = object(value, 'texture preview');
    if (data.eventId !== eventId || data.resourceId !== texture.resourceId) return invalid('texture preview identity');
    const mip = integer(data.mip, 'texture preview mip', 0, Math.min(31, texture.mips - 1));
    const slice = integer(data.slice, 'texture preview slice', 0, texture.arraySize - 1);
    if (!renderDocPreviewMip(texture, mip) || (selection.mip !== undefined && mip !== selection.mip) ||
        (selection.slice !== undefined && slice !== selection.slice)) return invalid('texture preview subresource');
    const width = Math.max(1, Math.floor(texture.width / 2 ** mip));
    const height = Math.max(1, Math.floor(texture.height / 2 ** mip));
    if (typeof data.outputAttachment !== 'boolean') return invalid('texture output attachment');
    if (data.width !== width || data.height !== height || typeof data.pngBase64 !== 'string' ||
        !isPreviewPng(data.pngBase64, width, height, 700 * 1024)) return invalid('texture preview PNG');
    return {eventId, resourceId: texture.resourceId, mip, slice, width, height,
        outputAttachment: data.outputAttachment, pngBase64: data.pngBase64};
}
