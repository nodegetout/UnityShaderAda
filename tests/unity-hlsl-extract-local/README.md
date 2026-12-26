# HLSL extract local variable

The shared include contains two identical `inputValue + 0.25f` expressions and a cast argument to `Choose`. The expected edits extract the shared expression into `const float extractedValue` and extract the cast into `const uint extractedValue2`. The typed declaration keeps the call bound to the unsigned overload.

Run the checked-in originals or the three flat files saved by the VS Code host. Set `ADA_EXTRACT_LOCAL_OUTPUT` to an existing empty directory when running the host, then use that directory as `ADA_EXTRACT_LOCAL_FIXTURE`.

```sh
node tests/unity-hlsl-extract-local/run.cjs /path/to/Unity 6000.7.1f1
ADA_EXTRACT_LOCAL_FIXTURE=/path/to/saved-output node tests/unity-hlsl-extract-local/run.cjs /path/to/Unity 6000.7.1f1
```

The runner verifies the exact expected edits in saved-output mode and leaves those files in place. Unity creates a temporary project, compiles pass `ExtractA`, checks a green center pixel `[0, 255, 0, 255]`, and reads `1.0` from the `CSMain` dispatch.
