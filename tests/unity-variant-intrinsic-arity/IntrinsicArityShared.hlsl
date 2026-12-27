#ifndef ADA_INTRINSIC_ARITY_SHARED_INCLUDED
#define ADA_INTRINSIC_ARITY_SHARED_INCLUDED

#define ADA_CLAMP_ARGUMENTS blend + 0.25, 0.0, 1.0

float IntrinsicValue()
{
    float blend = lerp(0.0, 1.0 // LERP_ARITY_START
#if ADA_ARITY_PROFILE == 0 || ADA_ARITY_PROFILE == 2
        , 0.75
#endif
    ); // LERP_ARITY_END

#if ADA_ARITY_PROFILE == 2
    return clamp(blend, 0.0); // CLAMP_ARITY
#else
    return clamp(ADA_CLAMP_ARGUMENTS);
#endif
}

#endif
