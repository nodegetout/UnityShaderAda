float ReadHeader()
{
    return lerp(
        0.0,
        1.0
        #if defined(ARITY_FULL)
        , 0.5
        #endif
    );
}
