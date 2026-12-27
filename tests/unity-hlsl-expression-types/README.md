# Unity Metal HLSL expression typing

The runner creates a temporary Built-in project. It generates and imports a separate HLSLPROGRAM target 4.5 Shader for each expression, records Unity's compiler severity, file, line and message, and reads the center pixel where compilation succeeds. A green pixel confirms the expression evaluated to the checked value.

```sh
node tests/unity-hlsl-expression-types/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-hlsl-expression-types/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-hlsl-expression-types/run.cjs /path/to/Unity7 7000.0.0b2
```

All three listed Editors agreed on the outcomes and diagnostic contents.

| Expression | Metal compiler and GPU outcome |
| --- | --- |
| Initialize or assign `float4` from `float2` | Error, cannot implicitly convert |
| Initialize or assign `float2` from `float4` | Accepted, first two components retained |
| Scalar to vector or matrix initialization, scalar plus vector | Accepted, scalar broadcasts |
| `float2 + float3` | Accepted, result checks the first two components |
| `float2x2 + float3x2` and `float2x2 + float2x3` | Accepted, result checks the smaller matrix |
| `float2x3 + float3x2` | Error, type mismatch |
| `if` with `float2` or `float2x2` | Error, condition must evaluate to scalar |
| `while` with `float2` or `float2x2` | Error, scalar value expected |
| Ternary with a vector or matrix condition and matching branch shape | Accepted, component-wise selection checked |
| Numeric and bool scalar conditions, scalar reduction via `any` and `all` | Accepted |

The scalar loop control can print a loop-unrolling warning. These fixtures cover the listed expression shapes on Unity Metal.
