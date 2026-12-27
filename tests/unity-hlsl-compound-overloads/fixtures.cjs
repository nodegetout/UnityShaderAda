const {returnHeader} = require('../unity-hlsl-overload-return/fixtures.cjs');
const {expressionHeader} = require('../unity-hlsl-expression-members/fixtures.cjs');

const probe = `float ProbeExpressions() {
    float2 v = float2(3, 4);
    float2 values[2]; values[1] = float2(5, 6);
    Sample samples[2]; samples[1].lanes = values[1];
    float probeExact = Scope::Build(v).vectorTone.y;
    float probeArithmetic = Scope::Build(v + float3(1, 2, 3)).vectorTone.y;
    float probeTernary = Scope::Build(false ? v : 7.0).vectorTone.y;
    float probeScalarIndex = Scope::Build(v[1]).scalarTone;
    float probeArrayIndex = Scope::Build(values[1]).vectorTone.y;
    float probeStructIndex = Scope::Build(samples[1].lanes).vectorTone.y;
    return probeExact + probeArithmetic + probeTernary + probeScalarIndex + probeArrayIndex + probeStructIndex;
}`;

const includes = `#include "ReturnTypes.hlsl"
#include "ExpressionTypes.hlsl"`;

module.exports = {files: {
    'ReturnTypes.hlsl': returnHeader,
    'ExpressionTypes.hlsl': expressionHeader,
    'ExpressionAcceptance.shader': `Shader "Hidden/UnityShaderAda/RiderExpressionAcceptance" {
    SubShader {
        Pass {
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma vertex vert_img
            #include "UnityCG.cginc"
            #pragma fragment frag
            #pragma target 4.5
${includes.split('\n').map(line => '            ' + line).join('\n')}

${probe.split('\n').map(line => '            ' + line).join('\n')}
            float4 frag(v2f_img input) : SV_Target { return float4(ProbeExpressions() / 255.0, 0, 0, 1); }
            ENDHLSL
        }
    }
}
`,
    'ExpressionAcceptance.compute': `#pragma kernel CompareExpression
${includes}

${probe}
RWStructuredBuffer<float> Output;
[numthreads(1, 1, 1)]
void CompareExpression(uint3 id : SV_DispatchThreadID) { Output[id.x] = ProbeExpressions(); }
`,
}};
