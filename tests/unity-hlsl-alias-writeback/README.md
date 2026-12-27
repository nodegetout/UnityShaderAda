# Unity HLSL alias identity and numeric writeback

The runner compiles separate HLSL Shader cases in a temporary Built-in project and records compiler errors or Metal pixels. A shared Shader and Compute asset also use the same actual alias and converted writeback calls. They read RGBA `17,29,17,32` and buffer `17,29,17,32`.

| Probe | Observed result |
| --- | --- |
| Chained namespace aliases for vector, matrix, and struct types | Select the matching underlying-type overload |
| Alias local, formal parameter, constructor and cast | Preserve the expected vector overload selection |
| Two definitions using an alias and its underlying vector, matrix, or struct type | Call is ambiguous |
| Namespace-distinct structs with identical single-field layouts | A sole foreign-layout overload accepts the argument, and assignment between the structs succeeds. Competing overloads for both types are ambiguous with either struct argument. |
| `typedef float2 Pair[2]` and plain `float2[2]` | Calls succeed in both directions. Competing alias/underlying overloads are ambiguous. Different extents select the matching extent in the tested pair. |
| Function-local typedef shadowing an outer typedef | The nearer alias determines overload selection |
| Same-shape scalar and vector numeric `out` and `inout` | Tested conversions write back to the caller with expected values |
| Exact `in uint` versus converted `out float` for a uint variable | Selects `in uint` |
| Int variable versus `in uint` and `out float` | Selects `in uint` |
| Int variable versus `out uint` and `in float` | Selects `out uint` |
| Int variable versus uint and float `out` or `inout` overloads | Selects uint in both declaration orders |
| Two candidates each better on a different argument | Compiler reports ambiguity |
| Const, temporary and shape-changing writeback controls | Compiler rejects the tested calls |

```sh
node tests/unity-hlsl-alias-writeback/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-hlsl-alias-writeback/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-hlsl-alias-writeback/run.cjs /path/to/Unity7 7000.0.0b2
```

Set `ADA_HLSL_ALIAS_WRITEBACK_FIXTURE` to the flat host output from `ADA_HLSL_ALIAS_WRITEBACK_OUTPUT` to verify the actual renamed files. The runner requires only the vector overload declaration and its two calls to change from `Shade` to `RenamedShade`.
