import {cleanHlsl, hlslTokens, makeHlslSignature, type HlslSignature} from './hlslSignatures';
import {inCommentOrString} from './shaderCompletion';
import {withoutComments} from './shader';

const learn = 'https://learn.microsoft.com/en-us/windows/win32/direct3dhlsl/dx-graphics-hlsl-';
type IntrinsicSignature = readonly [returnType: string, ...parameters: string[]];
type Intrinsic = readonly [summary: string, ...signatures: IntrinsicSignature[]];

interface Reference {
    name: string;
    summary: string;
    url: string;
}

export interface HlslIntrinsicReference extends Reference {
    kind: 'intrinsic';
    signatures: HlslSignature[];
}

export interface HlslSemanticReference extends Reference {
    kind: 'semantic';
    syntax: string;
}

export type HlslBuiltinReference = HlslIntrinsicReference | HlslSemanticReference;

const intrinsics: Record<string, Intrinsic> = {
    abs: ['Computes the magnitude of each component.', ['T', 'T x']],
    min: ['Selects the smaller value per component.', ['T', 'T x', 'T y']],
    max: ['Selects the larger value per component.', ['T', 'T x', 'T y']],
    clamp: ['Constrains each component between the supplied lower and upper bounds.', ['T', 'T x', 'T low', 'T high']],
    saturate: ['Constrains each floating-point component to the interval from 0 to 1.', ['T', 'T x']],
    lerp: ['Linearly interpolates from x to y as s goes from 0 to 1. Values outside this interval extrapolate.',
        ['T', 'T x', 'T y', 'T s']],
    smoothstep: ['Interpolates smoothly from 0 to 1 between the minimum and maximum thresholds.', ['T', 'T min', 'T max', 'T x']],
    step: ['Returns 1 for each component where x meets or exceeds the edge, and 0 otherwise.', ['T', 'T edge', 'T x']],
    frac: ['Keeps the nonnegative fractional part of each component, below 1.', ['T', 'T x']],
    pow: ['Raises each base component to its corresponding exponent.', ['T', 'T base', 'T exponent']],
    dot: ['Computes the dot product by summing the componentwise products of two vectors.', ['scalar', 'vector x', 'vector y']],
    cross: ['Computes the perpendicular cross product of two three-component vectors.', ['float3', 'float3 x', 'float3 y']],
    normalize: ['Scales a vector to unit length. A zero-length vector has an undefined result.', ['vector', 'vector x']],
    length: ['Returns a vector’s Euclidean length.', ['float', 'vector x']],
    distance: ['Returns the Euclidean distance between two vectors.', ['float', 'vector x', 'vector y']],
    reflect: ['Computes the reflection of an incident vector about a surface normal.', ['vector', 'vector incident', 'vector normal']],
    refract: ['Computes a refracted direction from an incident vector, a normal and the relative refractive index.',
        ['vector', 'vector incident', 'vector normal', 'float eta']],
    mul: ['Performs scalar, vector or matrix multiplication. A left vector is treated as a row and a right vector as a column.',
        ['R', 'T lhs', 'U rhs']],
    tex2D: ['Samples a 2D texture through a legacy sampler. Explicit gradients can control mip selection.',
        ['float4', 'sampler2D sampler', 'float2 uv'],
        ['float4', 'sampler2D sampler', 'float2 uv', 'float2 gradientX', 'float2 gradientY']],
    ddx: ['Returns the screen-space derivative along the x axis.', ['T', 'T x']],
    ddy: ['Returns the screen-space derivative along the y axis.', ['T', 'T x']],
    fwidth: ['Adds the magnitudes of the x and y screen-space derivatives.', ['T', 'T x']],
    all: ['Checks whether every component is nonzero.', ['bool', 'T x']],
    any: ['Checks whether at least one component is nonzero.', ['bool', 'T x']],
};

type Semantic = readonly [name: string, description: string, type: string, indices?: 'any' | 'target'];

const semantics: Record<string, Semantic> = {
    POSITION: ['POSITION', 'Conventional input label for a mesh vertex position. With DXC it is a user semantic.', 'float3', 'any'],
    NORMAL: ['NORMAL', 'Conventional input label for a mesh vertex normal.', 'float3', 'any'],
    TANGENT: ['TANGENT', 'Conventional input label for a mesh tangent, often with handedness in the fourth component.', 'float4', 'any'],
    BINORMAL: ['BINORMAL', 'Conventional input label for a mesh bitangent.', 'float3', 'any'],
    TEXCOORD: ['TEXCOORD', 'Conventional label for texture coordinates or other user-defined interpolated data.', 'float2', 'any'],
    COLOR: ['COLOR', 'Conventional label for vertex color. DXC treats it as user-defined; pixel render-target outputs use SV_Target.', 'float4', 'any'],
    SV_POSITION: ['SV_Position', 'Carries clip-space position to rasterization and provides screen-space position to the pixel shader.', 'float4'],
    SV_TARGET: ['SV_Target', 'Writes a pixel shader color to a render target. The optional index selects the target slot.', 'float4', 'target'],
    SV_DEPTH: ['SV_Depth', 'Provides a depth value from the pixel shader.', 'float'],
    SV_VERTEXID: ['SV_VertexID', 'Provides the system-generated vertex identifier to the vertex shader.', 'uint'],
    SV_INSTANCEID: ['SV_InstanceID', 'Provides the system-generated instance identifier for instanced drawing.', 'uint'],
    SV_PRIMITIVEID: ['SV_PrimitiveID', 'Carries the primitive identifier to stages that read or emit primitives.', 'uint'],
    SV_ISFRONTFACE: ['SV_IsFrontFace', 'Indicates whether the rasterized primitive is front-facing.', 'bool'],
    SV_COVERAGE: ['SV_Coverage', 'Reads or writes the pixel shader’s multisample coverage mask.', 'uint'],
    SV_DISPATCHTHREADID: ['SV_DispatchThreadID', 'Provides the compute thread coordinate within the whole dispatch.', 'uint3'],
    SV_GROUPID: ['SV_GroupID', 'Provides the coordinate of the thread group within the dispatch.', 'uint3'],
    SV_GROUPTHREADID: ['SV_GroupThreadID', 'Provides the compute thread coordinate within its own group.', 'uint3'],
    SV_GROUPINDEX: ['SV_GroupIndex', 'Provides a flattened index for the compute thread within its group.', 'uint'],
};

export function hlslIntrinsic(name: string): HlslIntrinsicReference | undefined {
    if (!Object.hasOwn(intrinsics, name)) return;
    const [summary, ...signatures] = intrinsics[name];
    return {
        name, kind: 'intrinsic', summary, url: learn + name.toLowerCase(),
        signatures: signatures.map(([returnType, ...args]) => makeHlslSignature(returnType, name, args)),
    };
}

export function hlslSemantic(name: string): HlslSemanticReference | undefined {
    const match = /^([A-Za-z_]+)(\d*)$/.exec(name);
    if (!match) return;
    const key = match[1].toUpperCase();
    if (!Object.hasOwn(semantics, key)) return;
    const [base, summary, type, indices] = semantics[key];
    const index = match[2];
    if (index && (!indices || (indices === 'target' && !/^[0-7]$/.test(index)))) return;
    const semantic = base + index;
    return {name: semantic, kind: 'semantic', summary, url: learn + 'semantics', syntax: type + ' value : ' + semantic};
}

function semanticSlot(tokens: RegExpMatchArray[], index: number): boolean {
    if (tokens[index - 1]?.[0] !== ':') return false;
    let name = index - 2;
    const close = tokens[name]?.[0];
    if (close === ')' || close === ']') {
        const open = close === ')' ? '(' : '[';
        let depth = 1;
        while (--name >= 0 && depth) {
            if (tokens[name][0] === close) depth++;
            else if (tokens[name][0] === open) depth--;
            if (!depth) break;
        }
        name--;
    }
    return /^[A-Za-z_]\w*$/.test(tokens[name]?.[0] ?? '') &&
        /^(?:[A-Za-z_]\w*|>)$/.test(tokens[name - 1]?.[0] ?? '') &&
        !/^(?:return|case|else)$/.test(tokens[name - 1]?.[0] ?? '');
}

export function hlslBuiltinAt(source: string, offset: number): (HlslBuiltinReference & {start: number; end: number}) | undefined {
    const tokens = hlslTokens(cleanHlsl(source));
    const index = tokens.findIndex(token => token.index <= offset && offset < token.index + token[0].length);
    if (index < 0) return;
    const {[0]: name, index: start} = tokens[index];
    const reference = semanticSlot(tokens, index) ? hlslSemantic(name)
        : tokens[index + 1]?.[0] === '(' && !['.', '::', '->'].includes(tokens[index - 1]?.[0] ?? '')
            ? hlslIntrinsic(name)
            : undefined;
    if (reference) return {...reference, start, end: start + name.length};
}


export interface HlslBuiltinCompletion {
    label: string;
    kind: HlslBuiltinReference['kind'];
    summary: string;
    detail: string;
    insertText: string;
    snippet: boolean;
    start: number;
    end: number;
}

const semanticChoices = Object.values(semantics).flatMap(([name, , , indices]) => {
    const count = indices === 'target' || name === 'TEXCOORD' ? 8 : name === 'COLOR' ? 2 : indices ? 1 : 0;
    return [name, ...Array.from({length: count}, (_, index) => name + index)];
});

export function hlslBuiltinCompletions(source: string, offset: number): HlslBuiltinCompletion[] {
    if (!Number.isInteger(offset) || offset < 0 || offset > source.length) return [];
    const logicalPrefix = source.slice(0, offset).replace(/\\\r?\n/g, '');
    if (inCommentOrString(logicalPrefix)) return [];
    const logicalLine = withoutComments(logicalPrefix).split('\n').at(-1)!;
    if (/^[ \t]*#/.test(logicalLine)) return [];

    const prefix = /[A-Za-z_0-9]*$/.exec(source.slice(0, offset))![0];
    const start = offset - prefix.length;
    const end = offset + /^[A-Za-z_0-9]*/.exec(source.slice(offset))![0].length;
    const tokens = hlslTokens(cleanHlsl(source));
    const next = tokens.findIndex(token => token.index >= start);
    const slot = next < 0 ? tokens.length : next;
    const preceding = tokens[slot - 1]?.[0];
    if (preceding && ['.', '::', '->'].includes(preceding)) return [];

    if (semanticSlot(tokens, slot)) {
        return semanticChoices
            .filter(name => name.toLowerCase().startsWith(prefix.toLowerCase()))
            .map(name => {
                const reference = hlslSemantic(name)!;
                return {label: reference.name, kind: 'semantic', summary: reference.summary, detail: reference.syntax,
                    insertText: reference.name, snippet: false, start, end};
            });
    }

    const nextToken = tokens[slot]?.index < end ? tokens[slot + 1] : tokens[slot];
    const hasArguments = nextToken?.[0] === '(';
    return Object.keys(intrinsics).filter(name => name.startsWith(prefix)).map(name => {
        const reference = hlslIntrinsic(name)!;
        const signature = reference.signatures[0];
        const placeholders = signature.parameters.map(([from, to], index) => {
            const parameter = /[A-Za-z_]\w*$/.exec(signature.label.slice(from, to))![0];
            return '$' + '{' + (index + 1) + ':' + parameter + '}';
        });
        return {label: name, kind: 'intrinsic', summary: reference.summary, detail: signature.label,
            insertText: hasArguments ? name : name + '(' + placeholders.join(', ') + ')',
            snippet: !hasArguments, start, end};
    });
}

export interface HlslSemanticSpan {
    start: number;
    end: number;
    kind: 'intrinsic' | 'semantic' | 'unityGlobal' | 'unityMacro';
    builtinName: string;
}

// Built-in shader variables, checked against UnityShaderVariables.cginc.
// https://docs.unity3d.com/6000.0/Documentation/Manual/SL-UnityShaderVariables.html
const unityGlobals = new Set([
    '_Time', '_SinTime', '_CosTime', 'unity_DeltaTime',
    '_WorldSpaceCameraPos', '_ProjectionParams', '_ScreenParams', '_ZBufferParams',
    'unity_ObjectToWorld', 'unity_WorldToObject',
]);

const unityMacros = new Map<string, 'bare' | 'call'>([
    ['UNITY_MATRIX_MVP', 'bare'], ['UNITY_MATRIX_MV', 'bare'], ['UNITY_MATRIX_VP', 'bare'],
    // https://docs.unity3d.com/6000.0/Documentation/Manual/SinglePassInstancing.html
    // Checked against UnityInstancing.cginc.
    ['UNITY_VERTEX_INPUT_INSTANCE_ID', 'bare'], ['UNITY_VERTEX_OUTPUT_STEREO', 'bare'],
    ['UNITY_SETUP_INSTANCE_ID', 'call'], ['UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO', 'call'],
    ['UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX', 'call'],
]);

const expressionLeaders = /^(?:return|case|else|do|CGPROGRAM|CGINCLUDE|HLSLPROGRAM|HLSLINCLUDE)$/;
const identifierToken = /^[A-Za-z_]\w*$/;

/** Lexical candidates from one HLSL segment. Supply the shadowed names from its active context when available. */
export function hlslSemanticSpans(source: string, shadowedNames?: ReadonlySet<string>): HlslSemanticSpan[] {
    const tokens = hlslTokens(cleanHlsl(source));
    const spans: HlslSemanticSpan[] = [];
    for (const [index, token] of tokens.entries()) {
        const {[0]: name, index: start} = token;
        if (!identifierToken.test(name)) continue;
        const preceding = tokens[index - 1]?.[0] ?? '';
        if (['.', '::', '->'].includes(preceding)) continue;

        if (preceding === ':' && semanticSlot(tokens, index)) {
            const semantic = hlslSemantic(name);
            if (semantic) spans.push({start, end: start + name.length, kind: 'semantic', builtinName: semantic.name});
            continue;
        }

        if (shadowedNames?.has(name)) continue;
        // A preceding type-like word generally denotes a declaration, not an
        // intrinsic call or access to a predefined global.
        if (identifierToken.test(preceding) && !expressionLeaders.test(preceding)) continue;
        const call = tokens[index + 1]?.[0] === '(';
        const macro = unityMacros.get(name);
        let kind: HlslSemanticSpan['kind'] | undefined;
        if (call && Object.hasOwn(intrinsics, name)) kind = 'intrinsic';
        else if (!call && unityGlobals.has(name)) kind = 'unityGlobal';
        else if (macro === (call ? 'call' : 'bare')) kind = 'unityMacro';
        if (kind) spans.push({start, end: start + name.length, kind, builtinName: name});
    }
    return spans;
}
