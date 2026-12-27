const globalNamespace = 'namespace A { namespace B { float Shade(float x) { return x + 16; } } }';
const localWithoutB = 'namespace A { float Other(float x) { return x + 28; } }';
const localWithEmptyB = 'namespace A { namespace B { float Other(float x) { return x + 28; } } }';
const localWithShade = 'namespace A { namespace B { float Shade(float x) { return x + 28; } } }';
const outer = (local, target) => 'namespace Outer { ' + local +
    ' float Read() { float result = ' + target + '(1.0f); return result; } }';
const localWrongArity = 'namespace A { namespace B { float Shade(float x, float y) { return x + y + 50; } } }';
const localConversion = 'namespace A { namespace B { float Shade(uint x) { return x + 40; } } }';
const cases = {
    WrongArity: [[globalNamespace, outer(localWrongArity, 'A::B::Shade')], 'return Outer::Read();'],
    RootWithWrongArity: [[globalNamespace, outer(localWrongArity, '::A::B::Shade')], 'return Outer::Read();'],
    LocalConversionAgainstRootExact: [[globalNamespace, outer(localConversion, 'A::B::Shade')], 'return Outer::Read();'],
    RootExactAgainstLocalConversion: [[globalNamespace, outer(localConversion, '::A::B::Shade')], 'return Outer::Read();'],
    GlobalControl: [[globalNamespace], 'return A::B::Shade(1.0f);'],
    MissingNested: [[globalNamespace, outer(localWithoutB, 'A::B::Shade')], 'return Outer::Read();'],
    RootWithMissingNested: [[globalNamespace, outer(localWithoutB, '::A::B::Shade')], 'return Outer::Read();'],
    MissingMember: [[globalNamespace, outer(localWithEmptyB, 'A::B::Shade')], 'return Outer::Read();'],
    RootWithMissingMember: [[globalNamespace, outer(localWithEmptyB, '::A::B::Shade')], 'return Outer::Read();'],
    RootWithLocalMember: [[globalNamespace, outer(localWithShade, '::A::B::Shade')], 'return Outer::Read();'],
    LocalControl: [[globalNamespace, outer(localWithShade, 'A::B::Shade')], 'return Outer::Read();'],
};
function shaderSource(name, [declarations, body]) {
    return `Shader "Hidden/UnityShaderAda/QualifiedOverloadMatrix/${name}" {
    SubShader {
        Pass {
            Name "ObserveNamespaceFallback"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #pragma target 4.5
            #include "UnityCG.cginc"
            ${declarations.join('\n            ')}
            float Probe() { ${body} }
            float4 frag(v2f_img input) : SV_Target {
                return float4(Probe() / 255.0, 1, 0, 1);
            }
            ENDHLSL
        }
    }
}
`;
}

module.exports = {cases, shaderSource};
