# Unity stage-specific shader keywords on Metal

The Built-in fixture uses `multi_compile_local_vertex` and `multi_compile_local_fragment` for separate Material keywords. The vertex stage passes both flags it sees to the fragment stage. The fragment stage adds its own flags. The resulting RGBA values report the four observations independently.

| Channel | Compile-time flag |
| --- | --- |
| R | Vertex sees `VERTEX_FEATURE` |
| G | Vertex sees `FRAGMENT_FEATURE` |
| B | Fragment sees `FRAGMENT_FEATURE` |
| A | Fragment sees `VERTEX_FEATURE` |

The test compiles and renders a fresh Material with neither keyword, each keyword alone, and both together. It validates the Material flags and asserts these exact results, observed in the Built-in Editor on Metal with Unity `2022.3.62f3`, `6000.7.1f1`, and `7000.0.0b2`.

| Enabled on Material | RGBA |
| --- | --- |
| Neither | `[0, 0, 0, 0]` |
| `VERTEX_FEATURE` | `[255, 0, 0, 0]` |
| `FRAGMENT_FEATURE` | `[0, 0, 255, 0]` |
| Both | `[255, 0, 255, 0]` |

Set `ADA_STAGE_KEYWORD_FIXTURE` to an exported Shader path or a flat directory containing `StageKeywords.shader`. The runner verifies byte-for-byte equivalence with the checked-in Shader before it creates a temporary project.

```sh
npm run compile
mkdir -p /tmp/ada-stage-keyword-output
ADA_STAGE_KEYWORD_OUTPUT=/tmp/ada-stage-keyword-output node tests/variant-stage-keywords-host/run.cjs
ADA_STAGE_KEYWORD_FIXTURE=/tmp/ada-stage-keyword-output node tests/unity-variant-stage-keywords/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-variant-stage-keywords/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-variant-stage-keywords/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-variant-stage-keywords/run.cjs /path/to/Unity7 7000.0.0b2
```

The [Unity Manual on stage-specific keyword declarations](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-MultipleProgramVariants.html) describes graphics API differences. This fixture exercises the vertex and fragment split on Metal in the Built-in Editor. Tessellation, other stages and graphics APIs are outside its coverage.
