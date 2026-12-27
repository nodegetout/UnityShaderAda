Shader "Hidden/UnityShaderAda/StageEntries"
{
    SubShader
    {
        Pass
        {
            HLSLPROGRAM
            #pragma target 5.0
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma geometry GeometryMain
            #pragma hull HullMain
            #pragma domain DomainMain

            struct Control { float4 position : POSITION; };
            struct FragmentInput { float4 position : SV_Position; };
            struct PatchFactors { float edges[3] : SV_TessFactor; float inside : SV_InsideTessFactor; };

            Control Vert(Control point) { return point; }

            PatchFactors Patch(InputPatch<Control, 3> controlPoints)
            {
                PatchFactors factors;
                factors.edges[0] = 1;
                factors.edges[1] = 1;
                factors.edges[2] = 1;
                factors.inside = 1;
                return factors;
            }

            [domain("tri")]
            [partitioning("integer")]
            [outputtopology("triangle_cw")]
            [patchconstantfunc("Patch")]
            [outputcontrolpoints(3)]
            Control HullMain(InputPatch<Control, 3> controlPoints, uint index : SV_OutputControlPointID)
            {
                return controlPoints[index];
            }

            [domain("tri")]
            Control DomainMain(PatchFactors factors, const OutputPatch<Control, 3> patch, float3 bary : SV_DomainLocation)
            {
                Control result;
                result.position = patch[0].position * bary.x + patch[1].position * bary.y + patch[2].position * bary.z;
                return result;
            }

            [maxvertexcount(3)]
            void GeometryMain(triangle Control input[3], inout TriangleStream<FragmentInput> stream)
            {
                FragmentInput output;
                output.position = input[0].position;
                stream.Append(output);
                output.position = input[1].position;
                stream.Append(output);
                output.position = input[2].position;
                stream.Append(output);
            }

            float4 Frag(FragmentInput input) : SV_Target { return float4(1, 0, 0, 1); }
            ENDHLSL
        }
        Pass
        {
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma geometry GeometryMain
            #pragma hull HullMian
            #pragma domain DomainMian
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(0, 0, 1, 1); }
            ENDHLSL
        }
    }
}
