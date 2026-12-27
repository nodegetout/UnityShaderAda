# Unity macro replacement symbols

The runner creates a temporary Built-in Unity project and verifies two named Shader Passes and two kernels on Metal. The shared include declares both aliases before the target macros. `ReadBefore` invokes its deferred alias while `DEFERRED_SOURCE` is 17. `ReadAfter` invokes a forwarding wrapper after undefining and redefining the source to 29. The two Shader Passes encode those values in red, and the two Compute kernels write the same exact integers.

The consumers also exercise a separate stable `SOURCE` through the object-like `ALIAS` and through `FORWARD_ALIAS()`, which invokes `READ_ALIAS()`. Changing the value from 17 would change the pixels and buffer results.

```sh
node tests/unity-macro-replacement-symbols/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-macro-replacement-symbols/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-macro-replacement-symbols/run.cjs /path/to/Unity7 7000.0.0b2
```

To recompile the actual VS Code rename, set `ADA_MACRO_REPLACEMENT_FIXTURE` to the flat export containing the Shader, Compute shader and HLSL include. The runner checks that only the three standalone `SOURCE` tokens changed to `RENAMED_SOURCE` before launching Unity.
