import { regions, withoutComments } from './shader';

type Entry = readonly [summary: string, syntax: string, page: string];

export interface ShaderLabDocumentation {
    start: number;
    end: number;
    name: string;
    summary: string;
    syntax: string;
    url: string;
}

const manual = 'https://docs.unity3d.com/6000.0/Documentation/Manual/SL-';
const commands: Record<string, Entry> = {
    Shader: ['Declares a named shader and groups its material properties and rendering implementations.', 'Shader "<name>" { ... }', 'Shader'],
    SubShader: ['Defines an implementation Unity can select for the active pipeline and hardware.', 'SubShader { ... }', 'SubShader'],
    Pass: ['Defines one drawing step, including its program, tags, and render state.', 'Pass { ... }', 'Pass'],
    Properties: ['Declares serialized material defaults and controls shown in the Inspector.', 'Properties { _Name ("Label", Type) = Default }', 'Properties'],
    UsePass: ['Imports a named Pass from a shader. The Pass name in the reference is uppercase.', 'UsePass "<shader-name>/<PASS-NAME>"', 'UsePass'],
    Fallback: ['Supplies another shader’s SubShaders for consideration after this shader’s own SubShaders.', 'Fallback "<shader-name>"\nFallback Off', 'Fallback'],
    Name: ['Names a Pass so it can be referenced by UsePass or found by Material.FindPass.', 'Name "<pass-name>"', 'Name'],
    LOD: ['Sets the SubShader detail level used when Unity applies the shader LOD limit.', 'LOD <value>', 'ShaderLOD'],
    AlphaToMask: ['Converts the fragment alpha value to a sample coverage mask when multisampling is enabled.', 'AlphaToMask On | Off', 'AlphaToMask'],
    Blend: ['Controls how fragment output combines with the render target. Separate factors can be set for RGB and alpha.', 'Blend Off\nBlend <src> <dst>\nBlend <srcRGB> <dstRGB>, <srcAlpha> <dstAlpha>', 'Blend'],
    BlendOp: ['Changes the blend operation used when blending is enabled, for example to add, subtract, or take an extremum.', 'BlendOp <operation>\nBlendOp <operationRGB>, <operationAlpha>', 'BlendOp'],
    ColorMask: ['Selects the color channels a Pass can write. A render target index is optional.', 'ColorMask <channels> [target-index]', 'ColorMask'],
    Cull: ['Selects which polygon faces are omitted based on their winding.', 'Cull Back | Front | Off', 'Cull'],
    ZWrite: ['Controls writes to the depth buffer.', 'ZWrite On | Off', 'ZWrite'],
    ZTest: ['Chooses the comparison against the stored depth for a fragment.', 'ZTest <comparison>', 'ZTest'],
    ZClip: ['Selects depth clipping or clamping near the camera clipping planes.', 'ZClip True | False', 'ZClip'],
    Offset: ['Applies depth bias using a depth-slope factor and a constant device-depth offset.', 'Offset <factor>, <units>', 'Offset'],
    Stencil: ['Configures the stencil test and what gets written to the stencil buffer.', 'Stencil { Ref <value> Comp <comparison> Pass <operation> ... }', 'Stencil'],
};

const stencil: Record<string, Entry> = {
    Pass: ['Selects the stencil operation when both the stencil and depth tests pass.', 'Pass <operation>', 'Stencil'],
    Fail: ['Selects the stencil operation when the stencil test fails.', 'Fail <operation>', 'Stencil'],
    ZFail: ['Selects the stencil operation when the stencil test passes and the depth test fails.', 'ZFail <operation>', 'Stencil'],
    Ref: ['Sets the reference value used for stencil comparison or replacement.', 'Ref <value>', 'Stencil'],
    ReadMask: ['Selects the bits involved in the stencil comparison.', 'ReadMask <mask>', 'Stencil'],
    WriteMask: ['Selects the stencil bits that an operation can update.', 'WriteMask <mask>', 'Stencil'],
    Comp: ['Chooses the stencil comparison against the reference value.', 'Comp <comparison>', 'Stencil'],
};

const propertyTypes: Record<string, [summary: string, defaultValue: string]> = {
    Integer: ['A material property stored as an integer.', '1'],
    Int: ['A legacy integer-style material property backed by a floating-point value.', '1'],
    Float: ['A scalar floating-point material property.', '0.5'],
    Range: ['A floating-point property with an Inspector slider bounded by inclusive minimum and maximum values.', '0.5'],
    Color: ['An RGBA material property with an Inspector color picker.', '(1, 1, 1, 1)'],
    Vector: ['A four-component numeric property with independent component fields in the Inspector.', '(0, 0, 0, 0)'],
    '2D': ['A two-dimensional texture property.', '"white" {}'],
    '2DArray': ['An array of two-dimensional textures.', '"" {}'],
    '3D': ['A three-dimensional texture property.', '"" {}'],
    Cube: ['A cubemap texture property.', '"" {}'],
    CubeArray: ['An array of cubemap textures.', '"" {}'],
};

const renderStates = new Set(['AlphaToMask', 'Blend', 'BlendOp', 'ColorMask', 'Cull', 'ZWrite', 'ZTest', 'ZClip', 'Offset', 'Stencil']);
const stencilFaceCommand = /^(Comp|Pass|Fail|ZFail)(Front|Back)$/;

export function isShaderLabRenderStateCommand(name: string, inStencil: boolean): boolean {
    return inStencil ? Object.hasOwn(stencil, name) || stencilFaceCommand.test(name)
        : name !== 'Stencil' && renderStates.has(name);
}

function stencilDocumentation(name: string): Entry | undefined {
    const sided = stencilFaceCommand.exec(name);
    if (sided) {
        const [, command, face] = sided;
        const [summary] = stencil[command];
        const operand = command === 'Comp' ? 'comparison' : 'operation';
        return [`${summary} Applies to ${face.toLowerCase()}-facing polygons.`, `${name} <${operand}>`, 'Stencil'];
    }
    return Object.hasOwn(stencil, name) ? stencil[name] : undefined;
}

export function shaderLabDocumentation(source: string, offset: number): ShaderLabDocumentation | undefined {
    const clean = withoutComments(source);
    const tokens = [...clean.matchAll(/"(?:\\.|[^"\\\r\n])*"|\[\s*\w+\s*\]|\b\w+\b|[()[\]{},]/g)];
    const index = tokens.findIndex(token => token.index <= offset && offset < token.index + token[0].length);
    if (index === -1) return;

    const {0: name, index: start} = tokens[index];
    if (!/^\w+$/.test(name)) return;
    const scope = regions(source).filter(region => region.start < start && start < region.end).at(-1);
    if (scope?.program) return;

    let entry: Entry | undefined;
    const context = scope?.name;
    if (context === 'Properties') {
        const property = Object.hasOwn(propertyTypes, name) ? propertyTypes[name] : undefined;
        // A type is the token immediately after the quoted label and comma.
        if (property && tokens[index - 1]?.[0] === ',' && tokens[index - 2]?.[0].startsWith('"')
            && tokens[index - 3]?.[0] === '(' && /^[A-Za-z_]\w*$/.test(tokens[index - 4]?.[0] ?? '')) {
            const type = name === 'Range' ? 'Range(0, 1)' : name;
            entry = [property[0], '_Name ("Label", ' + type + ') = ' + property[1], 'Properties'];
        }
    } else if (context === 'Stencil') {
        entry = stencilDocumentation(name);
    } else if (name === 'Tags' && (context === 'SubShader' || context === 'Pass')) {
        entry = context === 'Pass'
            ? ['Defines Pass metadata, such as the LightMode used when the pipeline selects a Pass.', 'Tags { "LightMode" = "<mode>" }', 'PassTags']
            : ['Defines SubShader metadata, such as the render queue or compatible pipeline.', 'Tags { "Queue" = "<queue>" }', 'SubShaderTags'];
    } else if (
        (name === 'Shader' && !scope) ||
        (context === 'Shader' && ['SubShader', 'Properties', 'Fallback'].includes(name)) ||
        (context === 'SubShader' && ['Pass', 'UsePass', 'LOD'].includes(name)) ||
        (context === 'Pass' && name === 'Name') ||
        ((context === 'Pass' || context === 'SubShader') && renderStates.has(name))
    ) {
        entry = commands[name];
    }
    if (!entry) return;

    const [summary, syntax, page] = entry;
    return {start, end: start + name.length, name, summary, syntax, url: manual + page + '.html'};
}
