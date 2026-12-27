#ifndef ADA_LIVE_COMMENT_MACROS_INCLUDED
#define ADA_LIVE_COMMENT_MACROS_INCLUDED

//! ADA_LEVEL:1
#if defined(ADA_LIVE) && ADA_LEVEL == 2
static const float ToneLevelTwo = 23;
float ReadLiveTone() { return ToneLevelTwo; }
#elif defined(ADA_LEVEL) && ADA_LEVEL == 1
static const float ToneLevelOne = 13;
float ReadLiveTone() { return ToneLevelOne; }
#else
static const float ToneDefault = 7;
float ReadLiveTone() { return ToneDefault; }
#endif

#endif
