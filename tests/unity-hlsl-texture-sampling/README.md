# Unity Metal HLSL texture sampling

The runner creates a temporary Built-in project and a separate Shader per case. Each texture mip and array slice has distinct pixel values, with a separate value for the next texel along the x axis. The Shader reads those values on Metal or reports the compiler diagnostic at its marked `// PROBE` line.

```sh
node tests/unity-hlsl-texture-sampling/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-hlsl-texture-sampling/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-hlsl-texture-sampling/run.cjs /path/to/Unity7 7000.0.0b2
```

| Method | Confirmed core parameters and optional tail |
| --- | --- |
| Texture2D `SampleLevel` | Sampler, float2 coordinates, scalar LOD, optional int2 offset then writable uint status |
| Texture2D `SampleGrad` | Sampler, float2 coordinates, two float2 gradients, optional int2 offset then scalar clamp then writable uint status |
| Texture2DArray `Sample` | Sampler, float3 coordinates including the layer, optional int2 offset then scalar clamp then writable uint status |
| Texture2DArray `SampleLevel` | Sampler, float3 coordinates, scalar LOD, optional int2 offset then writable uint status |
| Texture2DArray `SampleGrad` | Sampler, float3 coordinates, two float2 gradients, optional int2 offset then scalar clamp then writable uint status |
| Texture2DArray `Load` | int4 location including the layer and mip, optional int2 offset then writable uint status |

Regular Texture2D explicit LOD and gradients select mip 1 and read red 43. The tested offsets select the adjacent mip-0 texel and read red 23. Array sampling at mip 0 distinguishes layer 0 and 1 with red 23 and 29. The layer-1 offset reads 35. Mip-1 SampleLevel, SampleGrad and Load from layer 1 read 79, while mip-1 Load from layer 0 reads 61.

Wider coordinates, gradients and LODs tested here truncate with a warning. Tested scalar coordinates and gradients broadcast. A float2 array coordinate, explicit float1 gradient, and an int3 array Load location are rejected. Writable status forms compile, but the tested status cases all read red zero. A literal status is rejected. `Texture2DArray<float2>` returns a value with a readable y lane and rejects z. A bare `Texture2DArray` Load has an alpha lane.

All three listed Unity versions agreed on the values and compiler diagnostics. The reusable `fixtures.cjs` exports the Shader cases, generator and `TextureSamplingTypes.hlsl` contents.

The isolated VS Code checks use these same fixtures. Set `ADA_EXTENSION_ROOT` to an installed VSIX directory to test a packaged build.

```sh
npm run compile
ADA_UNITY_EDITOR_INCLUDES="/path/to/CGIncludes" node tests/hlsl-texture-sampling-host/run.cjs
```
