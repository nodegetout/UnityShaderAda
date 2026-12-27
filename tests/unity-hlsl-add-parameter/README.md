# HLSL Add Parameter

The Shader and Compute fixtures call a shared `ScaleEnergy` overload and `BiasEnergy`, both declared in a separate prototype header. Adding a required `ScaleEnergy` parameter updates both callers. Adding an optional `BiasEnergy` parameter puts its default in the prototype and leaves the Compute call untouched. The function bodies, neighboring `ScaleEnergy(float2, float2, float)` overload, and existing default remain byte-for-byte identical.

Run the originals or the flat export of all four files saved by the VS Code host. Set `ADA_ADD_PARAMETER_OUTPUT` to an existing empty directory when running the host, then pass that directory to the native runner.

```sh
node tests/unity-hlsl-add-parameter/run.cjs /path/to/Unity 6000.7.1f1
ADA_ADD_PARAMETER_FIXTURE=/path/to/saved-output node tests/unity-hlsl-add-parameter/run.cjs /path/to/Unity 6000.7.1f1
```

The runner stages the validated files in a temporary project, compiles pass `AddA`, checks a green center pixel `[0, 255, 0, 255]`, and verifies the `CSMain` dispatch writes `1.0`.
