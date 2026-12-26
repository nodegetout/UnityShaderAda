export interface UnityShaderReference {
    readonly name: string;
    readonly kind: 'variable' | 'macro' | 'function';
    readonly availability: 'unity' | 'builtin' | 'urp' | 'srp';
    readonly syntax: string;
    readonly summary: string;
    readonly url: string;
    /** A documented include for a specific pipeline, or the SRP Core definition path. */
    readonly include?: string;
}

const manual = 'https://docs.unity3d.com/6000.0/Documentation/Manual/';
const variables = manual + 'SL-UnityShaderVariables.html';
const instancing = manual + 'SinglePassInstancing.html';
const builtinFunctions = manual + 'SL-BuiltinFunctions.html';
const transformations = manual + 'urp/use-built-in-shader-methods-transformations.html';
const lighting = manual + 'urp/use-built-in-shader-methods-lighting.html';
const textures = manual + 'urp/writing-shaders-urp-unlit-texture.html';
const urpLibrary = 'Packages/com.unity.render-pipelines.universal/ShaderLibrary/';
const srpLibrary = 'Packages/com.unity.render-pipelines.core/ShaderLibrary/';

const entries = new Map<string, UnityShaderReference>();

function add(kind: UnityShaderReference['kind'], availability: UnityShaderReference['availability'],
    url: string, records: readonly (readonly [name: string, syntax: string, summary: string])[], include?: string): void {
    for (const [name, syntax, summary] of records) {
        entries.set(name, {name, kind, availability, syntax, summary, url, include});
    }
}

add('variable', 'unity', variables, [
    ['_Time', 'float4 _Time', 'Scaled time in seconds packed as (t/20, t, 2t, 3t).'],
    ['_SinTime', 'float4 _SinTime', 'Sine of scaled time at rates t/8, t/4, t/2 and t.'],
    ['_CosTime', 'float4 _CosTime', 'Cosine of scaled time at rates t/8, t/4, t/2 and t.'],
    ['unity_DeltaTime', 'float4 unity_DeltaTime', 'Frame delta, reciprocal delta, smoothed delta, and reciprocal smoothed delta.'],
    ['_WorldSpaceCameraPos', 'float3 _WorldSpaceCameraPos', 'Camera position in world space.'],
    ['_ProjectionParams', 'float4 _ProjectionParams', 'Projection flip sign, near plane, far plane, and reciprocal far plane.'],
    ['_ScreenParams', 'float4 _ScreenParams', 'Camera target width and height in pixels, followed by one plus their respective reciprocals.'],
    ['_ZBufferParams', 'float4 _ZBufferParams', 'Projection-dependent coefficients for linearizing depth buffer samples.'],
    ['unity_ObjectToWorld', 'float4x4 unity_ObjectToWorld', 'Current object-to-world transformation.'],
    ['unity_WorldToObject', 'float4x4 unity_WorldToObject', 'Inverse of the current object-to-world transformation.'],
]);

add('macro', 'unity', variables, [
    ['UNITY_MATRIX_MVP', 'UNITY_MATRIX_MVP', 'Model-view-projection matrix for the current object.'],
    ['UNITY_MATRIX_MV', 'UNITY_MATRIX_MV', 'Model-view matrix for the current object.'],
    ['UNITY_MATRIX_VP', 'UNITY_MATRIX_VP', 'View-projection matrix for the current camera.'],
]);

add('macro', 'unity', instancing, [
    ['UNITY_VERTEX_INPUT_INSTANCE_ID', 'UNITY_VERTEX_INPUT_INSTANCE_ID', 'Declares the instance ID field in vertex inputs for instanced draws.'],
    ['UNITY_VERTEX_OUTPUT_STEREO', 'UNITY_VERTEX_OUTPUT_STEREO', 'Adds stereo eye routing fields to vertex outputs for supported XR modes.'],
    ['UNITY_SETUP_INSTANCE_ID', 'UNITY_SETUP_INSTANCE_ID(input)', 'Initializes the instance ID and the applicable stereo eye index from the shader input.'],
    ['UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO', 'UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(output)', 'Writes stereo routing information for the current eye into the vertex output.'],
    ['UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX', 'UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input)', 'Restores the stereo eye index from the interpolated input after the vertex stage.'],
]);

add('function', 'builtin', builtinFunctions, [
    ['UnityObjectToClipPos', 'float4 UnityObjectToClipPos(float3 positionOS)', 'Transforms an object-space position to homogeneous clip coordinates.'],
    ['UnityObjectToViewPos', 'float3 UnityObjectToViewPos(float3 positionOS)', 'Transforms an object-space position to camera view space.'],
], 'UnityCG.cginc');

add('function', 'urp', transformations, [
    ['GetVertexPositionInputs', 'VertexPositionInputs GetVertexPositionInputs(float3 positionOS)', 'Returns the vertex position in world, view, clip, and normalized device coordinates.'],
    ['GetVertexNormalInputs', 'VertexNormalInputs GetVertexNormalInputs(float3 normalOS)', 'Builds a world-space tangent basis from an object-space normal and optional tangent.'],
], urpLibrary + 'Core.hlsl');

add('function', 'urp', lighting, [
    ['GetMainLight', 'Light GetMainLight()', 'Returns the main light parameters. Shadow-aware overloads accept additional inputs.'],
    ['GetAdditionalLight', 'Light GetAdditionalLight(uint lightIndex, float3 positionWS)', 'Reads a per-object additional light for the given world-space position.'],
    ['GetAdditionalLightsCount', 'int GetAdditionalLightsCount()', 'Returns the per-object light count for the Forward loop. Forward+ uses a separate clustered light loop.'],
], urpLibrary + 'Lighting.hlsl');

add('function', 'srp', transformations, [
    ['TransformObjectToHClip', 'float4 TransformObjectToHClip(float3 positionOS)', 'Transforms an object-space point to homogeneous clip space.'],
], srpLibrary + 'SpaceTransforms.hlsl');

add('macro', 'srp', textures, [
    ['TEXTURE2D', 'TEXTURE2D(textureName)', 'Declares a 2D texture resource through the SRP graphics API abstraction.'],
    ['SAMPLER', 'SAMPLER(samplerName)', 'Declares a sampler for texture filtering and addressing.'],
    ['SAMPLE_TEXTURE2D', 'SAMPLE_TEXTURE2D(textureName, samplerName, uv)', 'Samples a 2D texture at the supplied UV using the given sampler.'],
]);
add('macro', 'unity', textures, [
    ['TRANSFORM_TEX', 'TRANSFORM_TEX(uv, textureName)', 'Applies the tiling and offset stored in the named texture property’s _ST vector.'],
]);

export function lookupUnityShaderReference(name: string): UnityShaderReference | undefined {
    return entries.get(name);
}

function isSingleSpellingEdit(name: string, candidate: string): boolean {
    if (name.length !== candidate.length) return false;
    const first = [...name].findIndex((letter, index) => letter !== candidate[index]);
    if (first < 0) return false;

    // With one differing position a substitution is enough. Otherwise only
    // a swapped adjacent pair can match the remaining unchanged suffix.
    if (name.slice(first + 1) === candidate.slice(first + 1)) return true;
    return name[first] === candidate[first + 1] && name[first + 1] === candidate[first] &&
        name.slice(first + 2) === candidate.slice(first + 2);
}

export function suggestUnityShaderSpelling(
    name: string, allowedAvailability: readonly UnityShaderReference['availability'][],
    allowedKinds: readonly UnityShaderReference['kind'][],
): UnityShaderReference | undefined {
    if (!/^[A-Za-z_]\w*$/.test(name) || entries.has(name)) return undefined;

    let suggestion: UnityShaderReference | undefined;
    for (const entry of entries.values()) {
        if (!allowedAvailability.includes(entry.availability) || !allowedKinds.includes(entry.kind) ||
            !isSingleSpellingEdit(name, entry.name)) continue;
        if (suggestion) return undefined;
        suggestion = entry;
    }
    return suggestion;
}
