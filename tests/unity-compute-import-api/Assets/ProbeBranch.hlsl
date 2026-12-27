uint ReadBranch() {
#if defined(PROFILE_BAD)
    return UnknownOnlyInBadKernel;
#else
    return 17;
#endif
}
