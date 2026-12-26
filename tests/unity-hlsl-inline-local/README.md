# HLSL inline local variable

The common include tests two inlines. `gain` reads an unchanged function parameter and contributes twice to the output. `lane` converts a non-integral float to a `uint` before calling the corresponding overload of `Choose`. The transformed expression preserves both declared types. A local increment and an `out` call stay in place.

Run the checked-in originals or the three flat files saved by the VS Code host.

```sh
node tests/unity-hlsl-inline-local/run.cjs /path/to/Unity 6000.7.1f1
ADA_INLINE_LOCAL_FIXTURE=/path/to/saved-output node tests/unity-hlsl-inline-local/run.cjs /path/to/Unity 6000.7.1f1
```

The runner verifies the exact expected changes in saved-output mode and leaves those files in place. In a temporary project, Unity must compile pass `InlineA`, render a green center pixel `[0, 255, 0, 255]`, and write `1.0` from the `CSMain` dispatch.
