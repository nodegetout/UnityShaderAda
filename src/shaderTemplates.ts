export type ShaderTemplateKind =
    'builtin-unlit' | 'builtin-surface' | 'builtin-image-effect' |
    'urp-unlit' | 'urp-fullscreen' | 'hdrp-unlit' | 'compute';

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

const imageEffect = {
    'builtin-image-effect': {
        sourceProperty: '        _MainTex ("Source", 2D) = "white" {}\n',
        tags: '',
        pass: 'ImageEffect',
        program: 'CGPROGRAM',
        end: 'ENDCG',
        vertex: 'vert_img',
        includes: '#include "UnityCG.cginc"',
        parameters: '            sampler2D _MainTex;\n            half _EffectStrength;',
        input: 'v2f_img',
        fragmentSetup: '',
        sample: 'tex2D(_MainTex, input.uv)'
    },
    'urp-fullscreen': {
        sourceProperty: '',
        tags: '        Tags { "RenderPipeline" = "UniversalPipeline" }\n',
        pass: 'Fullscreen',
        program: 'HLSLPROGRAM',
        end: 'ENDHLSL',
        vertex: 'Vert',
        includes: '#pragma target 3.5\n'
            + '            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"\n'
            + '            #include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"',
        parameters: '            CBUFFER_START(UnityPerMaterial)\n'
            + '                half _EffectStrength;\n'
            + '            CBUFFER_END',
        input: 'Varyings',
        fragmentSetup: '                UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);\n',
        sample: 'SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, input.texcoord)'
    }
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

    if (kind === 'builtin-image-effect' || kind === 'urp-fullscreen') {
        const options = imageEffect[kind];
        return `Shader "${title}"
{
    Properties
    {
${options.sourceProperty}        _EffectStrength ("Grayscale Strength", Range(0, 1)) = 0
    }

    SubShader
    {
${options.tags}        Cull Off
        ZWrite Off
        ZTest Always

        Pass
        {
            Name "${options.pass}"
            ${options.program}
            #pragma vertex ${options.vertex}
            #pragma fragment Frag
            ${options.includes}

${options.parameters}

            half4 Frag(${options.input} input) : SV_Target
            {
${options.fragmentSetup}                half4 color = ${options.sample};
                half gray = dot(color.rgb, half3(0.2126h, 0.7152h, 0.0722h));
                color.rgb = lerp(color.rgb, half3(gray, gray, gray), _EffectStrength);
                return color;
            }
            ${options.end}
        }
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
