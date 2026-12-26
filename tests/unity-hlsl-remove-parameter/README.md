# HLSL Remove Unused Parameter

The shared prototype gives the unused `spare` parameter a default. The Shader passes it explicitly with an attached comment. The Compute Shader omits it. Removing the parameter updates the prototype, definition, and explicit Shader call. The Compute call and neighboring overload stay byte-for-byte identical.

Run the originals or the flat export of all four files saved by the VS Code host. Set `ADA_REMOVE_PARAMETER_OUTPUT` to an existing empty directory when running the host, then pass that directory to the native runner.

```sh
node tests/unity-hlsl-remove-parameter/run.cjs /path/to/Unity 6000.7.1f1
ADA_REMOVE_PARAMETER_FIXTURE=/path/to/saved-output node tests/unity-hlsl-remove-parameter/run.cjs /path/to/Unity 6000.7.1f1
```

The runner stages the validated files in a temporary project, compiles pass `RemoveA`, checks a green center pixel `[0, 255, 0, 255]`, and verifies the `CSMain` dispatch writes `1.0`.
