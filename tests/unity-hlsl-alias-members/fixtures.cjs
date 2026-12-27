const aliasHeader = `#ifndef ADA_ALIAS_MEMBER_TYPES
#define ADA_ALIAS_MEMBER_TYPES
namespace Shape {
    typedef vector<float, 2> VectorBase;
    typedef VectorBase Lanes;
    struct Leaf {
        float tone;
        Lanes channels;
    };
    typedef Leaf LeafAlias;
    typedef LeafAlias LeafLink;
    struct Branch { LeafLink leaf; };
    typedef Branch BranchAlias;
    typedef BranchAlias BranchLink;
    struct Root { BranchLink branch; };
    typedef Root RootAlias;
    typedef RootAlias RootLink;
}
typedef Shape::RootLink Payload;
typedef Shape::Lanes ChannelAlias;

Payload MakePayload() {
    Payload payload;
    payload.branch.leaf.tone = 13;
    payload.branch.leaf.channels = float2(3, 4);
    return payload;
}
#endif
`;

const cases = {
    AliasReceiver: {
        setup: 'Shape::LeafLink leaf; leaf.tone = 17;',
        probe: 'return leaf.tone;',
    },
    NestedAliasMembers: {
        setup: 'Payload payload = MakePayload();',
        probe: 'return payload.branch.leaf.tone;',
    },
    ReturnedAliasMembers: {
        probe: 'return MakePayload().branch.leaf.tone;',
    },
    AliasVectorSwizzle: {
        setup: 'ChannelAlias channels = float2(3, 4);',
        probe: 'return channels.yx.x;',
    },
    NestedAliasVectorSwizzle: {
        setup: 'Payload payload = MakePayload();',
        probe: 'return payload.branch.leaf.channels.y;',
    },
    AliasNumericPromotion: {
        setup: 'Payload payload = MakePayload(); ChannelAlias tone = payload.branch.leaf.channels + 2.0;',
        probe: 'return tone.y;',
    },
    UnknownAliasedField: {
        setup: 'Shape::LeafLink leaf; leaf.tone = 17;',
        probe: 'return leaf.missingTone;',
    },
    UnknownNestedAliasedField: {
        setup: 'Payload payload = MakePayload();',
        probe: 'return payload.branch.leaf.missingTone;',
    },
    AliasVectorOutOfRange: {
        setup: 'ChannelAlias channels = float2(3, 4);',
        probe: 'return channels.z;',
    },
    NestedAliasVectorOutOfRange: {
        setup: 'Payload payload = MakePayload();',
        probe: 'return payload.branch.leaf.channels.z;',
    },
    AliasVectorMixedSwizzle: {
        setup: 'ChannelAlias channels = float2(3, 4);',
        probe: 'return channels.xg.x;',
    },
    AliasVectorRepeatedWrite: {
        setup: 'ChannelAlias channels = float2(3, 4);',
        probe: 'channels.xx = float2(1, 2); return channels.x;',
    },
    AliasVectorWideInit: {
        setup: 'ChannelAlias channels = float2(3, 4);',
        probe: 'float4 wide = channels; return wide.x;',
    },
};

function shaderSource(name, {setup = '', probe}) {
    return `Shader "Hidden/UnityShaderAda/AliasMemberMatrix/${name}" {
    SubShader {
        Pass {
            Name "ObserveAliasMembers"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #pragma target 4.5
            #include "UnityCG.cginc"
            #include "AliasTypes.hlsl"
            float Probe() {
                ${setup}
                ${probe} // PROBE
            }
            float4 frag(v2f_img input) : SV_Target {
                return float4(Probe() / 255.0, 1, 0, 1);
            }
            ENDHLSL
        }
    }
}
`;
}

module.exports = {aliasHeader, cases, shaderSource};
