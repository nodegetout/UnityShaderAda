# Unity Metal HLSL resource calls and buffer elements

The runner creates a temporary Built-in project. It generates a separate Shader or Compute asset per probe and supplies a 2×2 point-sampled texture plus structured buffers. It verifies compiler diagnostics or actual Metal pixels and Compute outputs.

```sh
node tests/unity-hlsl-resource/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-hlsl-resource/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-hlsl-resource/run.cjs /path/to/Unity7 7000.0.0b2
```

| Probe | Observed result |
| --- | --- |
| `Texture2D<float4>.Sample(SamplerState, float2[, int2])` | Samples the expected texel. Numeric scalar coordinates broadcast and larger vector coordinates truncate with a warning. |
| Sample offsets | Tested scalar offsets broadcast. Larger vectors truncate with a warning. A struct offset is rejected. |
| Wrong sampler or too few Sample arguments | The compiler rejects a comparison sampler, numeric argument, or missing coordinates. |
| Sample clamp and residency status | Scalar and vector clamp compile, with a truncation warning for the vector. Writable `uint` status compiles and the tested status case reads red zero. A literal status is rejected. |
| `Texture2D<float4>.Load(int3[, int2])` | Reads the expected texel. A scalar index broadcasts, a float3 converts to int3, and int4 truncates with a warning. Int2 and int1 coordinates are rejected. |
| Load residency status and return lanes | Writable status compiles and the tested status case reads red zero. Literal status is rejected. Ordinary Load can access alpha or red, and rejects `.q`. |
| `StructuredBuffer<ProbePayload>` | Indexed struct fields and lane swizzles read the expected values. Float index `1.75` selects element 1. A vector index and an unknown field are rejected. |
| `RWStructuredBuffer<ProbePayload>` | Compute reads back a field assignment and whole-struct copy. Vector index and unknown field are rejected. |

The explicit `float1`/`int1` constructor probes differ from true scalar broadcast. Errors and warnings point to the generated asset and `// PROBE` line. Compute error messages include the kernel name. The 2022.3 Editor reports Compute asset basenames, while 6.7 and 7 Beta include the `Assets/` path. The fixture module exports both Shader and Compute generators and the shared include for VS Code host tests.

Run the isolated VS Code checks from a compiled checkout or point `ADA_EXTENSION_ROOT` at an installed VSIX directory. Set `ADA_UNITY_EDITOR_INCLUDES` to the corresponding Editor's `CGIncludes` path.

```sh
npm run compile
ADA_UNITY_EDITOR_INCLUDES="/path/to/CGIncludes" node tests/hlsl-resource-host/run.cjs
```
