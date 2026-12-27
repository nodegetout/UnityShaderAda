# Unity HLSL qualified namespace fallback

The runner generates separate Shader probes in a temporary Built-in project and asserts Metal diagnostics or GPU readback. Red values identify the bound function in each probe.

| Qualified lookup in the enclosing namespace | Result |
| --- | --- |
| Local `A` lacks `B` | Root `A::B::Shade(float)` is used, red 17 |
| Local `A::B` lacks `Shade` | Root `A::B::Shade(float)` is used, red 17 |
| Local `A::B::Shade(float)` exists | Local function is used, red 29 |
| Local `A::B::Shade(float,float)` exists for a one-argument call | Compiler error names the local function and reports no matching one-parameter function |
| Local `A::B::Shade(uint)` and exact root `A::B::Shade(float)` exist for a float argument | Local conversion is selected, red 41 |
| Explicit `::A::B::Shade(1.0f)` in an assignment | Root function is selected, red 17 |

The shared Shader and Compute fixture include positive cases and produce RGBA `17,17,29,17` and buffer values `17,17,29,17,17`.

```sh
node tests/unity-hlsl-namespace-fallback/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-hlsl-namespace-fallback/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-hlsl-namespace-fallback/run.cjs /path/to/Unity7 7000.0.0b2
```

To recompile VS Code rename output, set `ADA_HLSL_NAMESPACE_FALLBACK_FIXTURE` to the flat three-file export created with `ADA_HLSL_NAMESPACE_FALLBACK_OUTPUT`. The runner checks the exact root `RootShade` and local `LocalShade` edits and recompiles copies of the exported files.
