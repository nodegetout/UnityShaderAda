# HLSL unused local variables

The Shader and Compute fixtures both call `InspectLocals(0.75)` from the shared include. The initializer calls `Bump` with an `inout` argument, so its side effect raises the returned value to 1.0. The Shader produces green `[0, 255, 0, 255]` in pass `UnusedA`, and the `CSMain` dispatch writes 1.0 to its output buffer.

Run the original fixture or pass the flat output directory from the VS Code quick-fix test.

```sh
node tests/unity-hlsl-unused-locals/run.cjs /path/to/Unity 6000.7.1f1
ADA_UNUSED_LOCALS_FIXTURE=/path/to/saved-output node tests/unity-hlsl-unused-locals/run.cjs /path/to/Unity 6000.7.1f1
```

The optional saved-output mode byte-checks that the sole change across the three files is deletion of the `removeMe` declaration. The write-only assignment and side-effecting initializer must remain. In either mode, a temporary Unity project synchronously compiles the named Shader pass, reads back the rendered center pixel, dispatches the Compute Shader, and validates the buffer result.
