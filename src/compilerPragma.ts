import {withoutComments} from './shader';
import {inCommentOrString} from './shaderCompletion';

type Directive = 'target' | 'require' | 'only_renderers' | 'exclude_renderers';
type Slot = 'model' | 'feature' | 'renderer' | 'keyword';

interface PragmaItem {
    label: string;
    detail: string;
    documentation: string;
}

interface PragmaToken {
    label: string;
    start: number;
    end: number;
}

const models: Record<string, string> = {
    '2.0': 'Basic shader model with eight interpolators.',
    '2.5': 'Unity’s default target, with derivatives.',
    '3.0': 'Ten interpolators, explicit texture LOD and fragment position.',
    '3.5': 'Integer operations, texture arrays, instancing and four render targets.',
    '4.0': 'The 3.5 capabilities plus geometry-shader support.',
    '4.5': 'Compute, random-write resources and multisampled textures without requiring geometry support.',
    '4.6': 'Tessellation, cubemap arrays and multisampled textures, in addition to the 4.0 capabilities.',
    '5.0': 'Compute, random-write resources, tessellation and multisampled textures, in addition to the 4.0 capabilities.',
    'gl4.1': 'Unity’s OpenGL 4.1 target, equivalent to target 4.6.'
};

const features: Record<string, string> = {
    derivatives: 'Screen-space derivative instructions.',
    interpolators10: 'At least ten vertex-to-fragment interpolators.',
    interpolators15: 'At least fifteen vertex-to-fragment interpolators.',
    interpolators32: 'At least thirty-two vertex-to-fragment interpolators.',
    samplelod: 'Texture sampling at an explicit mip level.',
    fragcoord: 'Fragment access to screen-space coordinates.',
    integers: 'Native integer and bitwise operations.',
    mrt4: 'At least four simultaneous render targets.',
    mrt8: 'At least eight simultaneous render targets.',
    '2darray': 'Arrays of two-dimensional textures.',
    cubearray: 'Arrays of cubemap textures.',
    instancing: 'GPU instancing.',
    geometry: 'Geometry shader stage.',
    compute: 'Compute shaders.',
    randomwrite: 'Random writes to GPU resources.',
    uav: 'Random writes to GPU resources.',
    tesshw: 'Hardware tessellation.',
    tessellation: 'Hull and domain shader stages.',
    msaatex: 'Multisampled textures.',
    sparsetex: 'Sparse textures and residency information.',
    framebufferfetch: 'Read framebuffer values in the fragment shader.',
    fbfetch: 'Read framebuffer values in the fragment shader.',
    setrtarrayindexfromanyshader: 'Choose a render-target array layer from any shader stage.'
};

const newerFeatures: Record<string, string> = {
    barycentrics: 'Fragment barycentric coordinates.',
    inlineraytracing: 'Inline ray queries.',
    groupshared: 'Memory shared among threads in a group.',
    int64: '64-bit integer operations.',
    int64bufferatomics: '64-bit atomic operations on GPU buffers.',
    int64groupsharedatomics: '64-bit atomic operations in group-shared memory.',
    native16bit: 'Native 16-bit data types.',
    quadshuffle: 'Exchange values across a group of four lanes.',
    wavebasic: 'Basic operations across lanes in a wave.',
    waveballot: 'Collect boolean results across a wave into a bit mask.',
    wavemath: 'Arithmetic and reductions across a wave.',
    wavemultiprefix: 'Wave prefix operations over a subset of lanes.',
    waveshuffle: 'Exchange values across lanes in a wave.',
    wavevote: 'Vote on conditions across lanes in a wave.'
};

const renderers: Record<string, string> = {
    d3d11: 'Direct3D shader compiler backend.',
    glcore: 'Desktop OpenGL Core.',
    gles3: 'OpenGL ES 3.x and WebGL 2.0.',
    metal: 'Metal graphics on supported Apple platforms.',
    ps4: 'PlayStation 4.',
    ps5: 'PlayStation 5.',
    switch: 'Nintendo Switch.',
    vulkan: 'Vulkan graphics.'
};

const logical = /(?:\\(?:\r\n|\r|\n)|[^\r\n])*/y;
const directives = /^[ \t\uFEFF]*#[ \t]*pragma[ \t]+(target|require|only_renderers|exclude_renderers)(?=[ \t]|$)/;
const tokenPattern = /[A-Za-z0-9_.]+|:/g;

function pragmaLine(source: string, offset: number) {
    if (offset < 0 || offset > source.length) return;
    let start = source.lastIndexOf('\n', offset - 1) + 1;
    while (start > 0) {
        const previous = source[start - 2] === '\r' ? start - 3 : start - 2;
        if (source[previous] !== '\\') break;
        start = source.lastIndexOf('\n', previous - 1) + 1;
    }
    logical.lastIndex = start;
    const raw = logical.exec(source)![0];
    if (!raw.includes('pragma') || inCommentOrString(source.slice(0, offset))) return;
    const text = withoutComments(source).slice(start, start + raw.length)
        .replace(/\\(?:\r\n|\r|\n)/g, splice => ' '.repeat(splice.length));
    const directive = directives.exec(text);
    if (!directive || offset < start + directive[0].length + 1) return;
    const argumentOffset = start + directive[0].length;
    const tail = text.slice(directive[0].length);
    if (/[^\w.\t :]/.test(tail)) return;
    const tokens: PragmaToken[] = [...tail.matchAll(tokenPattern)].map(token => ({
        label: token[0], start: argumentOffset + token.index, end: argumentOffset + token.index + token[0].length
    }));
    const current = tokens.find(token => token.label !== ':' && token.start <= offset && offset <= token.end);
    return {directive: directive[1] as Directive, tokens, current};
}

function pragmaSlot(line: NonNullable<ReturnType<typeof pragmaLine>>, offset: number): Slot | undefined {
    const {directive, tokens, current} = line;
    const colon = tokens.find(token => token.label === ':');
    if (directive === 'target') {
        if (colon) return;
        const model = tokens[0];
        if (!model || current === model || offset < model.start) return 'model';
        return Object.hasOwn(models, model.label) ? 'keyword' : undefined;
    }
    if (directive === 'require') {
        if (!colon || offset <= colon.start) return 'feature';
        if (tokens[0] === colon || tokens.filter(token => token.label === ':').length > 1) return;
        return 'keyword';
    }
    return colon ? undefined : 'renderer';
}

function listFor(slot: Slot, version: string | undefined, keywords: readonly string[]) {
    const generation = Number(version?.split('.')[0] ?? 0);
    const stream = Number(version?.split('.')[1] ?? 0);
    const modern = generation === 6 || generation === 7 || generation >= 6000;
    const latest = generation >= 7000 || generation === 7 ||
        ((generation === 6 || generation === 6000) && stream >= 7);
    const legacy = generation >= 2019 && generation <= 2022;
    if (slot === 'model') return models;
    if (slot === 'feature') return latest ? {...features, ...newerFeatures} : features;
    if (slot === 'keyword') return Object.fromEntries(keywords.filter(keyword => /^[A-Za-z_]\w*$/.test(keyword) &&
        !/^_+$/.test(keyword)).map(keyword => [keyword, 'Applies this compiler setting when the shader keyword is enabled.']));
    return {...renderers,
        ...(legacy ? {gles: 'OpenGL ES 2.0 and WebGL 1.0 in legacy Unity versions.', xboxone: 'Xbox One graphics backend.'} : {}),
        ...(generation !== 2019 ? {xboxseries: 'Xbox Series X and S graphics backend.'} : {}),
        ...(modern ? {playstation: 'PlayStation 4 and PlayStation 5 compiler alias.'} : {})};
}

export function compilerRendererNames(version?: string) {
    return Object.keys(listFor('renderer', version, []));
}

function reference(slot: Slot, version?: string) {
    const generation = Number(version?.split('.')[0] ?? 0);
    const modern = generation === 6 || generation === 7 || generation >= 6000;
    if (modern && slot === 'renderer') {
        return 'https://docs.unity.com/en-us/engine/6000.0/manual/materials-and-shaders/shaders/writing-custom/shader-writing/writing-shader-tags/sl-shader-compilation-apis';
    }
    if (modern) {
        const command = slot === 'feature' ? 'require' : 'target';
        return `https://docs.unity.com/en-us/engine/6000.7/manual/materials-and-shaders/shaders/reference/sl-pragma-${command}`;
    }
    const page = slot === 'renderer' ? 'SL-ShaderCompilationAPIs.html' : 'SL-ShaderCompileTargets.html';
    return `https://docs.unity3d.com/${generation === 2019 ? '2019.4' : '2022.3'}/Documentation/Manual/${page}`;
}

function pragmaItem(label: string, detail: string, slot: Slot, version?: string): PragmaItem {
    return {label, detail, documentation: detail + '\n\n[Unity Manual](' + reference(slot, version) + ')'};
}

export function compilerPragmaCompletion(source: string, offset: number, keywords: readonly string[] = [], version?: string) {
    const line = pragmaLine(source, offset);
    const slot = line && pragmaSlot(line, offset);
    if (!line || !slot) return;
    const start = line.current?.start ?? offset;
    const end = line.current?.end ?? offset;
    const prefix = source.slice(start, offset);
    const known = listFor(slot, version, keywords);
    const used = new Set(line.tokens.filter(token => token !== line.current &&
        pragmaSlot({...line, current: token}, token.start) === slot).map(token => token.label));
    const items = Object.entries(known).filter(([label]) => !used.has(label) &&
        (slot === 'keyword' ? label.startsWith(prefix) : label.startsWith(prefix.toLowerCase())))
        .map(([label, detail]) => pragmaItem(label, detail, slot, version));
    return {start, end, slot, items};
}

export function compilerPragmaHover(source: string, offset: number, version?: string) {
    const line = pragmaLine(source, offset);
    const slot = line && pragmaSlot(line, offset);
    if (!line?.current || !slot || slot === 'keyword') return;
    const {label, start, end} = line.current;
    const known = listFor(slot, version, []);
    return Object.hasOwn(known, label) ? {...pragmaItem(label, known[label], slot, version), start, end} : undefined;
}
