# Unity local keyword conflicts

The Built-in fixture has identical fragment programs in two Shader Passes. FirstOrder declares `#pragma multi_compile_local _ FIRST SECOND`, and SecondOrder reverses the keywords. A new Material is used for every case. The test compiles the Pass, blits into a linear render target, and records the Material's two keyword flags alongside the actual center pixel.

The test requires blue for no keyword, red for FIRST alone, and green for SECOND alone in both Passes. The Shader has a separate yellow branch for both defines. Enabling both Material keywords in each order records the actual color and compiler state for that Editor. The fixture makes no precedence assumption for these conflicts.

```sh
node tests/unity-variant-keyword-conflicts/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-variant-keyword-conflicts/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-variant-keyword-conflicts/run.cjs /path/to/Unity7 7000.0.0b2
```

The test uses a temporary project and reports the graphics device. Diagnostic logs remain available if the runner fails.
