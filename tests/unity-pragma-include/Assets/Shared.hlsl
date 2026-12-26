#pragma multi_compile_local _ FEATURE_ON

#if defined(PASS_A)
float3 SelectedPassColor() { return float3(1, 0, 0); }
#elif defined(PASS_B)
float3 SelectedPassColor() { return float3(0, 1, 0); }
#endif

#if defined(FEATURE_ON)
float3 SelectedVariantColor() { return float3(0, 0, 1); }
#else
float3 SelectedVariantColor() { return float3(0, 0, 0); }
#endif

float4 frag(v2f_img input) : SV_Target
{
    return float4(SelectedPassColor() + SelectedVariantColor(), 1);
}
