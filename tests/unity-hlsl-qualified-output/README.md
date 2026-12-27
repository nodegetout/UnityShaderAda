# Unity qualified output overloads

The runner opens a temporary Built-in project and checks a self-contained Shader and Compute shader on Metal. Both call the included `First::Choose` overload family with an exact `in float` local, an exact `out float2` local, an exact `inout uint` local, and a writable `float4.yz` swizzle. The swizzle result includes the four components so the untouched lanes contribute to the readback.

The Shader pixel is RGBA `11,29,43,58`. Compute reads `11,29,43,58`. Negative qualifier and copy-back behavior is covered by the separate Unity qualified-prefix matrix.

```sh
node tests/unity-hlsl-qualified-output/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-hlsl-qualified-output/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-hlsl-qualified-output/run.cjs /path/to/Unity7 7000.0.0b2
```

Set `ADA_HLSL_QUALIFIED_OUTPUT_FIXTURE` to the flat export created with `ADA_HLSL_QUALIFIED_OUTPUT_EXPORT` in the VS Code host test. The runner checks that the `out float2` declaration, direct output call and swizzle call were renamed exactly to `RenamedChoose`. It copies the exported bytes into a temporary project for recompilation and leaves the export read only.
