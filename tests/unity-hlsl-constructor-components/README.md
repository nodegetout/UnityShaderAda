# HLSL constructor component counts

The positive fixtures mix scalars and vectors in nested constructors, use a swizzle, construct a matrix from vector rows, and use explicit scalar casts `(float4)0.25` and `(float2x2)0.25`. The Unity runner compiles pass `ConstructorA`, verifies a green center pixel `[0, 255, 0, 255]`, and reads a value of `1.0` from the `CSMain` dispatch.

Four negative fixtures isolate short and long vector constructors, a short matrix constructor, and a nested vector constructor with too many components. Each must produce a compiler error at the marked expression. Unity 2022.3, 6.7 and 7 Beta rejected all five single-argument cases below. The runner now requires that outcome.

| Probe | HLSL |
| --- | --- |
| Vector splat | `float4(0.25)` |
| Matrix splat | `float2x2(1.0)` |
| Vector truncation | `float2(float4(0.25, 0.5, 0.75, 1.0))` |
| Vector growth | `float4(float2(0.25, 0.5))` |
| Single matrix row | `float2x2(float2(0.25, 0.5))` |

Two additional `HLSLPROGRAM` probes with their own vertex function report `ACCEPT` or `REJECT` for `float4(0.25)` and `float4()`.

Run from the repository root with an installed Editor and a compute-capable graphics device.

```sh
node tests/unity-hlsl-constructor-components/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-hlsl-constructor-components/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
```
