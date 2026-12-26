export type ShaderTemplateKind = 'builtin-unlit' | 'builtin-surface' | 'urp-unlit' | 'hdrp-unlit' | 'compute';

const unlit = {
    'builtin-unlit': {
        tags: '',
        passTags: '',
        program: 'CGPROGRAM',
        end: 'ENDCG',
        target: '',
        includes: '#include "UnityCG.cginc"',
        transform: 'UnityObjectToClipPos(float4(positionOS, 1.0))',
    },
    'urp-unlit': {
        tags: '        Tags { "RenderPipeline" = "UniversalPipeline" }\n',
        passTags: '            Tags { "LightMode" = "SRPDefaultUnlit" }\n',
        program: 'HLSLPROGRAM',
        end: 'ENDHLSL',
        target: '',
        includes: '#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"',
        transform: 'TransformObjectToHClip(positionOS)',
    },
    'hdrp-unlit': {
        tags: '        Tags { "RenderPipeline" = "HDRenderPipeline" }\n',
        passTags: '            Tags { "LightMode" = "ForwardOnly" }\n',
        program: 'HLSLPROGRAM',
        end: 'ENDHLSL',
        target: '            #pragma target 4.5\n',
        includes: '#include "Packages/com.unity.render-pipelines.core/ShaderLibrary/Common.hlsl"\n'
            + '            #include "Packages/com.unity.render-pipelines.high-definition/Runtime/ShaderLibrary/ShaderVariables.hlsl"',
        transform: 'TransformObjectToHClip(positionOS)',
    },
};

export function shaderTemplate(kind: ShaderTemplateKind, name: string): string {
    const title = name.trim();
    if (!title || /["\\\u0000-\u001f\u007f\u2028\u2029]/.test(name)
        || title.split('/').some(part => !part.trim() || ['.', '..'].includes(part.trim()))) {
        throw new Error('Enter a valid shader name with non-empty slash-separated segments.');
    }

    if (kind === 'compute') {
        return `#pragma kernel WriteIndex

RWStructuredBuffer<uint> Result;

[numthreads(1, 1, 1)]
void WriteIndex(uint3 threadID : SV_DispatchThreadID)
{
    Result[threadID.x] = threadID.x;
}
`;
    }

    if (kind === 'builtin-surface') {
        return `Shader "${title}"
{
    SubShader
    {
        Tags { "RenderType" = "Opaque" }

        CGPROGRAM
        #pragma surface Shade Lambert

        struct Input
        {
            float3 worldPos;
        };

        void Shade(Input inputData, inout SurfaceOutput outputData)
        {
            outputData.Albedo = lerp(0.4, 0.8, frac(inputData.worldPos.y));
            outputData.Alpha = 1.0;
        }
        ENDCG
    }
}
`;
    }

    const options = unlit[kind];
    return `Shader "${title}"
{
    SubShader
    {
${options.tags}        Pass
        {
${options.passTags}            ${options.program}
${options.target}            #pragma vertex Vert
            #pragma fragment Frag
            ${options.includes}

            float4 Vert(float3 positionOS : POSITION) : SV_POSITION
            {
                return ${options.transform};
            }

            half4 Frag() : SV_Target
            {
                return half4(0.35, 0.7, 0.5, 1.0);
            }
            ${options.end}
        }
    }
}
`;
}
