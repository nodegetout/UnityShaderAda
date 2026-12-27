# Unity HLSL qualified overloads

This runner imports a shared HLSL header with real qualified call sites in a Shader and a Compute shader. It also generates separate Shaders for ranking and ambiguity probes. The project is temporary and uses Built-in rendering on Metal.

```sh
node tests/unity-hlsl-qualified-overloads/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-hlsl-qualified-overloads/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-hlsl-qualified-overloads/run.cjs /path/to/Unity7 7000.0.0b2
```

| Ranking probe | Actual result |
| --- | --- |
| Exact `float`, `uint`, and `float2` candidates | Exact argument type wins |
| Sole numeric conversion `uint → float` | Accepted |
| Sole broadcast `int → int2` | Accepted |
| `int` against `float` and `int2` | `int2` wins in both declaration orders |
| `float` against `uint` and `float2` | `float2` wins |
| `int` against `float` and `uint` | `uint` wins |
| Sole truncation `float4 → float2` | Accepted and retains the first two lanes |
| `float4` against `float2` and `uint4` | `uint4` wins |
| Sole widening `float2 → float4` | Compiler rejects implicit conversion |
| `(float, float)` against `(float, uint)` and `(uint, float)` | Compiler reports ambiguous function call in both declaration orders |
| Trailing default and writable `out`/`inout` | Accepted and produce expected values |

The shared passes read RGBA `17,29,43,53` and `71,61,125,29`. Compute reads `17,29,43,53,71,61,125,29`. The values cover same-arity overloads, a unique vector conversion, equal-spelling functions in different namespaces, a nested namespace, a reopened namespace and a trailing default.

For actual VS Code rename output, export the three flat files via `ADA_HLSL_QUALIFIED_OVERLOAD_OUTPUT`, then set `ADA_HLSL_QUALIFIED_OVERLOAD_FIXTURE` to that directory. The runner requires the exact rename of the `First::Shade(float)` declaration and its direct and reopened callers to `RenamedShade`. Other overloads, namespaces and nonrenamed bytes are compared to the baseline before temporary import.
