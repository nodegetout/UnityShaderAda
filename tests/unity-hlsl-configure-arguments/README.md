# HLSL Configure Arguments

The Shader and Compute fixtures call a shared `BlendEnergy(float value)`, declared in a separate prototype header. The VS Code edit appends the required `float newParameter` to both declarations and supplies a different configured expression at each of the five call sites. The existing arguments and function body stay byte-for-byte identical.

Run the originals or the flat export of all four files saved by the VS Code host. Set `ADA_CONFIGURE_ARGUMENTS_OUTPUT` to an existing empty directory when running the host, then pass that directory to the native runner.

```sh
node tests/unity-hlsl-configure-arguments/run.cjs /path/to/Unity 6000.7.1f1
ADA_CONFIGURE_ARGUMENTS_FIXTURE=/path/to/saved-output node tests/unity-hlsl-configure-arguments/run.cjs /path/to/Unity 6000.7.1f1
```

The runner stages the validated files in a temporary project, compiles pass `ConfigureA`, checks a green center pixel `[0, 255, 0, 255]`, and verifies the `CSMain` dispatch writes `1.0`.
