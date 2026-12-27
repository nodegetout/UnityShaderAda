# HLSL Change Parameter Type

The Shader and Compute fixtures call two overloads of `MigrateEnergy`, declared in a separate prototype header. The scalar overload starts with an `int amount` and uses integer division. The migration makes the interface take a `float`, casts the scalar arguments explicitly, and reconstructs the original `int amount` at the definition's opening brace. The original function body, existing line count, and adjacent `float2` overload stay unchanged.

Run the originals or the flat export of all four files saved by the VS Code host. Use that export directory as `ADA_PARAMETER_TYPE_FIXTURE` for the native runner.

```sh
npm run compile
mkdir -p /tmp/ada-parameter-type-output
ADA_PARAMETER_TYPE_OUTPUT=/tmp/ada-parameter-type-output node tests/hlsl-parameter-type-host/run.cjs
node tests/unity-hlsl-parameter-type/run.cjs /path/to/Unity 6000.7.1f1
ADA_PARAMETER_TYPE_FIXTURE=/tmp/ada-parameter-type-output node tests/unity-hlsl-parameter-type/run.cjs /path/to/Unity 6000.7.1f1
```

The runner stages the validated files in a temporary project and compiles pass `TypeA`. The Shader only emits a green center pixel `[0, 255, 0, 255]` when the computed energy stays within `0.001` of `1.0`. The `CSMain` dispatch must write exactly `1.0`. Using floating-point division in the migrated body would yield `1.125` in Compute and fail the Shader's pixel check.
