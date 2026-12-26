float4 frag(v2f_img input) : SV_Target
{
#if defined(CUT)
    return float4(0, 0, 1, 1);
#elif defined(KEEP)
    return float4(0, 1, 0, 1);
#else
    return float4(1, 0, 0, 1);
#endif
}
