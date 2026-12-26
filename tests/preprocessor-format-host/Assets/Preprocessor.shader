Shader "Fixture/PreprocessorFormat" {
  SubShader {
    Pass {
      HLSLPROGRAM
        float4 frag() : SV_Target {
 #if defined(OUTER)
return float4(1, 0, 0, 1);
   #if defined(INNER) && \
 defined(EXTRA)
return float4(0, 1, 0, 1);
     #else
return float4(0, 0, 1, 1);
   #endif
 #else
return 0;
 #endif
        }
      ENDHLSL
    }
  }
}
