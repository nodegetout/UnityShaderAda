# Unity local keyword conflicts

The Built-in fixture has identical fragment programs in two Shader Passes. FirstOrder declares `#pragma multi_compile_local _ FIRST SECOND`, and SecondOrder reverses the keywords. A new Material is used for every case. The test compiles the Pass, blits into a linear render target, and records the Material's two keyword flags alongside the actual center pixel.

The test requires blue for no keyword, red for FIRST alone, and green for SECOND alone in both Passes. In local Metal runs using Unity `2022.3.62f3`, `6000.7.1f1`, and `7000.0.0b2`, both enabled flags remained set. For both enable orders, FirstOrder produced red (FIRST) and SecondOrder green (SECOND). The test asserts these results for this Built-in Editor fixture and keyword group.

```sh
npm run compile
mkdir -p /tmp/ada-keyword-editor-output
ADA_KEYWORD_EDITOR_OUTPUT=/tmp/ada-keyword-editor-output node tests/variant-keyword-editor-host/run.cjs
ADA_KEYWORD_CONFLICT_FIXTURE=/tmp/ada-keyword-editor-output node tests/unity-variant-keyword-conflicts/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-variant-keyword-conflicts/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-variant-keyword-conflicts/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-variant-keyword-conflicts/run.cjs /path/to/Unity7 7000.0.0b2
```

Set `ADA_KEYWORD_CONFLICT_FIXTURE` to an exported Shader path or a flat directory containing `KeywordConflicts.shader`. The runner requires byte-for-byte equivalence with the checked-in Shader. The test uses a temporary project and reports the graphics device. Diagnostic logs remain available if the runner fails.
