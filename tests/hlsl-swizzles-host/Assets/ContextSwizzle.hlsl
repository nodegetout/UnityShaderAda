float ReadContextSwizzle()
{
#if defined(WIDE_PASS) || defined(WIDE_FEATURE)
    float4 sample = float4(1, 0, 1, 1);
#else
    float2 sample = float2(1, 0);
#endif
    return sample.z;
}
