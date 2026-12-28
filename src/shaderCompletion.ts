import { regions } from './shader';

const renderState = ['AlphaToMask', 'Blend', 'BlendOp', 'ColorMask', 'Cull', 'Offset', 'Stencil', 'ZClip', 'ZTest', 'ZWrite'];
const keywords: Record<string, string[]> = {
    root: ['Shader'],
    Shader: ['Properties', 'SubShader', 'Fallback', 'CustomEditor', 'CustomEditorForRenderPipeline', 'Dependency', 'HLSLINCLUDE', 'CGINCLUDE'],
    SubShader: ['Pass', 'UsePass', 'GrabPass', 'Tags', 'LOD', 'HLSLINCLUDE', 'CGINCLUDE', ...renderState],
    Pass: ['Name', 'Tags', 'HLSLPROGRAM', 'CGPROGRAM', 'HLSLINCLUDE', 'CGINCLUDE', ...renderState],
    Properties: ['Float', 'Int', 'Integer', 'Range', 'Color', 'Vector', '2D', '3D', 'Cube', '2DArray', 'CubeArray'],
    Stencil: ['Ref', 'ReadMask', 'WriteMask', 'Comp', 'Pass', 'Fail', 'ZFail',
        'CompFront', 'PassFront', 'FailFront', 'ZFailFront', 'CompBack', 'PassBack', 'FailBack', 'ZFailBack'],
};

export function inCommentOrString(prefix: string): boolean {
    const tokens = prefix.matchAll(/"(?:\\.|[^"\\\r\n])*(?:"|\\?$)|\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)/g);
    for (const token of tokens) {
        const text = token[0];
        if (token.index! + text.length !== prefix.length) continue;
        if (text.startsWith('//')) return true;
        if (text.startsWith('/*')) return !text.endsWith('*/');
        return !/^"(?:\\.|[^"\\\r\n])*"$/.test(text);
    }
    return false;
}

export function shaderKeywords(source: string, offset: number): string[] {
    const prefix = source.slice(0, offset);
    if (inCommentOrString(prefix)) return [];

    // A trailing space keeps an unfinished enclosing block open at the cursor,
    // without treating a block whose closing delimiter was just typed as open.
    const active = regions(prefix + ' ').filter(block => block.start <= offset && offset < block.end).at(-1);
    if (active?.program) {
        const line = prefix.slice(prefix.lastIndexOf('\n') + 1);
        if (/^\s*#\s*pragma\s/.test(line)) {
            return ['vertex', 'fragment', 'target', 'require', 'multi_compile', 'shader_feature',
                'multi_compile_instancing', 'only_renderers', 'exclude_renderers'];
        }
        return ['float', 'float2', 'float3', 'float4', 'half', 'SV_POSITION', 'SV_Target'];
    }
    if (active?.name === 'Tags') {
        return active.parent?.name === 'Pass' ? ['"LightMode"', '"PassFlags"', '"RequireOptions"']
            : ['"RenderPipeline"', '"RenderType"', '"Queue"', '"IgnoreProjector"', '"DisableBatching"', '"PreviewType"'];
    }
    return keywords[active?.name ?? 'root'] ?? [];
}
