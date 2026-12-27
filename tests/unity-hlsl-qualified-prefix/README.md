# Unity HLSL qualified argument prefixes

The temporary Built-in Metal project compiles a shared Shader and Compute fixture and independent Shader probes. In both consumers the vector and scalar local arguments are assigned before calling `First::Mix` or `Second::Mix`. The shared Shader pixel is RGBA `17,29,43,255`. Compute reads `17,29,43`.

| Qualifier probe | Unity Metal result |
| --- | --- |
| Exact writable `float`, `float2`, and `uint` with different `in`, `out`, and `inout` signatures | Readbacks select the three expected overloads |
| Float literal with the mixed signatures | Selects the `in float` overload |
| Float2 expression or repeated swizzle with the mixed signatures | Selects `in float` and uses the first lane |
| Uint literal with the mixed signatures | Error, l-value specifies const object |
| Unique swizzle with an exact `out float2` overload | Accepts writing into the selected components |
| Float2 expression or repeated swizzle with only `out float2` | Error, out parameters require l-value arguments |
| `out float2` or `inout float2` with a scalar or `float4` variable | Error, output parameter conversion fails |
| `out float` or `inout float` with a `float2` variable | Error, output parameter conversion fails |
| Same-type `in` versus `out`, or `inout` versus `out`, with a writable float | Error, ambiguous function call |

```sh
node tests/unity-hlsl-qualified-prefix/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-hlsl-qualified-prefix/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-hlsl-qualified-prefix/run.cjs /path/to/Unity7 7000.0.0b2
```

Set `ADA_HLSL_QUALIFIED_PREFIX_FIXTURE` to the flat three-file export from `ADA_HLSL_QUALIFIED_PREFIX_OUTPUT` to recompile the unchanged restored host fixture. The runner checks byte identity before opening Unity and keeps exports read only.
