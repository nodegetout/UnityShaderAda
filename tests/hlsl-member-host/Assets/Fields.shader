Shader "Hidden/UnityShaderAda/HlslMember"
{
    HLSLINCLUDE
    struct SharedData
    {
        float sharedValue;
        float sharedWeight;
    };
    ENDHLSL

    SubShader
    {
        Pass
        {
            Name "A"
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_local _ MEMBER_FEATURE
            #include "VertexFields.hlsl"

            #if defined(MEMBER_FEATURE)
            struct VariantData
            {
                float commonValue;
                float featureOnly;
            };
            #else
            struct VariantData
            {
                float commonValue;
                float defaultOnly;
            };
            #endif

            float ReadVariant(VariantData variantItem)
            {
                return variantItem.commonValue;
            }

            struct PassData
            {
                float onlyFirst;
            };

            float FromParameter(IncludedData item)
            {
                return item.position.x + item.texCoord.x;
            }

            float ScopeCheck(IncludedData receiver)
            {
                float before = receiver.texCoord.x;
                {
                    SharedData receiver;
                    receiver.sharedValue = 1;
                    before += receiver.sharedValue;
                }
                return before + receiver.position.x;
            }

            float4 vert(float4 input : POSITION) : SV_Position { return input; }
            float4 frag() : SV_Target
            {
                PassData state;
                state.onlyFirst = 1;
                DataContainer container;
                container.inner.position = float3(0, 0, 0);
                container.entries[1].texCoord = float2(0, 0);
                IncludedData elements[1];
                elements[0].position = float3(0, 0, 0);
                return float4(state.onlyFirst, container.inner.position.x,
                    elements[0].position.x + container.entries[1].texCoord.x, 1);
            }
            ENDHLSL
        }
        Pass
        {
            Name "B"
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag

            struct PassData
            {
                float onlySecond;
            };

            float4 vert(float4 input : POSITION) : SV_Position { return input; }
            float4 frag() : SV_Target
            {
                PassData state;
                state.onlySecond = 1;
                return float4(state.onlySecond, 0, 0, 1);
            }
            ENDHLSL
        }
    }
}
