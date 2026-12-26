# HLSL Change Signature

The Shader and Compute callers share a function definition and a separate prototype. The edit moves `amount` after `tint` in the `CombineSignature(float, float2)` overload and exchanges its arguments at both callers. The Shader argument's block comment travels with its expression. The neighboring `CombineSignature(float2, float2)` overload and its calls stay byte-for-byte identical.

Run the originals or the flat export of all four files saved by the VS Code host. Set `ADA_CHANGE_SIGNATURE_OUTPUT` to an existing empty directory when running the host, then pass that directory to the native runner.

```sh
node tests/unity-hlsl-change-signature/run.cjs /path/to/Unity 6000.7.1f1
ADA_CHANGE_SIGNATURE_FIXTURE=/path/to/saved-output node tests/unity-hlsl-change-signature/run.cjs /path/to/Unity 6000.7.1f1
```

The native runner stages the validated files in a temporary game project, compiles pass `SignatureA`, checks a green center pixel `[0, 255, 0, 255]`, and verifies the `CSMain` dispatch writes `1.0`.
