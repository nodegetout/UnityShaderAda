# HLSL constructor component counts

The positive fixtures mix scalars and vectors in nested constructors, use a swizzle, and construct a matrix from vector rows. The Unity runner compiles pass `ConstructorA`, verifies a green center pixel `[0, 255, 0, 255]`, and reads a value of `1.0` from the `CSMain` dispatch.

Four negative fixtures isolate short and long vector constructors, a short matrix constructor, and a nested vector constructor with too many components. Each must produce a compiler error at the marked expression. The runner separately prints `ACCEPT` or `REJECT` for these single-argument cases.

| Probe | HLSL |
| --- | --- |
| Vector splat | `float4(0.25)` |
| Matrix splat | `float2x2(1.0)` |
| Vector truncation | `float2(float4(0.25, 0.5, 0.75, 1.0))` |
| Vector growth | `float4(float2(0.25, 0.5))` |
| Single matrix row | `float2x2(float2(0.25, 0.5))` |

Run from the repository root with an installed Editor and a compute-capable graphics device.

```sh
node tests/unity-hlsl-constructor-components/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-hlsl-constructor-components/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
```
