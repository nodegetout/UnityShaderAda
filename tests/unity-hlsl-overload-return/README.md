# Unity HLSL overloaded return types

The runner creates separate Shader assets in a temporary Built-in project. Each shader includes the same `ReturnTypes.hlsl`. On Metal, successful cases assert a readback from the member or swizzle of the selected overload's result. Failed cases check the Unity compiler error and the original generated Shader path and probe line. ShaderMessage does not expose a column in the tested Editors.

| Successful call | Red channel |
| --- | --- |
| Exact scalar and vector calls accessing fields unique to their return structs | 11 and 22 |
| Qualified sibling namespace call with vector argument | 42 |
| `int2` converting to `float2`, with a nonviable `float4` candidate | 22 |
| Swizzles on the `float4` and `float2` return values | 27 and 13 |
| Writable vector argument or unique swizzle selects the `out` overload and reads its return and written lane | 60 each |
| Temporary vector argument with competing `in float` and `out float2` overloads | 11 from the input overload |

The compiler rejects fields and swizzles missing from the selected return type. It diagnoses cross-argument ranking and alias-equivalent overloads as ambiguous, a zero-argument call as wrong arity, and implicit widening from `float2` to `float4` or `float2x2` to `float3x3` as conversion errors.

```sh
node tests/unity-hlsl-overload-return/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-hlsl-overload-return/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-hlsl-overload-return/run.cjs /path/to/Unity7 7000.0.0b2
```
