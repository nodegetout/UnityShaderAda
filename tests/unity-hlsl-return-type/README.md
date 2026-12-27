# HLSL Change Return Type

The shared `ReturnEnergy(int)` fixture has two branches that return fractional expressions through an integer return type. The migration changes the signature to return `float`, preserves truncation by wrapping each original return expression in `(float)(int)(...)`, and wraps each matched call in `((int)(ReturnEnergy(...)))` to preserve the downstream `Consume(int)` overload. The adjacent `ReturnEnergy(float2)` and `Consume(float)` path remain unchanged.

Run the originals or the flat export of all four files saved by the VS Code host. Use that export directory as `ADA_RETURN_TYPE_FIXTURE` for the native runner.

```sh
npm run compile
mkdir -p /tmp/ada-return-type-output
ADA_RETURN_TYPE_OUTPUT=/tmp/ada-return-type-output node tests/hlsl-return-type-host/run.cjs
node tests/unity-hlsl-return-type/run.cjs /path/to/Unity 6000.7.1f1
ADA_RETURN_TYPE_FIXTURE=/tmp/ada-return-type-output node tests/unity-hlsl-return-type/run.cjs /path/to/Unity 6000.7.1f1
```

The runner checks the exported bytes and stages them in a temporary project. Unity compiles pass `ReturnTypeA`, checks its green center pixel `[0, 255, 0, 255]`, and verifies `CSMain` writes `1.0`. Omitting both caller-side casts changes the result to `0.625` and turns the Shader output red. The export check also verifies both return casts, since the caller casts could otherwise hide their absence.
