# Unity HLSL alias member access

The runner generates separate Shader assets in a temporary Built-in project. Each Shader includes the same typedef chains and marks one expression line with `// PROBE`. On Metal the runner asserts the red channel of a valid expression or the compiler's primary error text and file/line. Unity's ShaderMessage records did not expose a column in the three tested versions.

| Probe | Observed result |
| --- | --- |
| Struct alias field access | Red 17 |
| Nested field chain through multiple alias layers, including from a returned value | Red 13 |
| Vector typedef chained swizzle and nested alias-vector field swizzle | Red 4 |
| Scalar promotion in an expression using an alias-vector field | Red 6 |
| Missing field on a struct alias or nested alias chain | `invalid subscript 'missingTone'` |
| Out-of-range `.z` on an alias of float2, directly or through fields | `invalid subscript 'z'` |
| Mixed `.xg` swizzle | `invalid subscript 'xg'` |
| Write to a repeated `.xx` swizzle | `l-value specifies const object` |
| Widen alias of float2 to float4 | `cannot implicitly convert from 'typedef typedef typedef float2' to 'float4'` |

The 13 cases yielded identical GPU readbacks and primary error messages on the three tested Editors.

```sh
node tests/unity-hlsl-alias-members/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-hlsl-alias-members/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-hlsl-alias-members/run.cjs /path/to/Unity7 7000.0.0b2
```
