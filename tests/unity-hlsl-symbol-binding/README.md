# Unity shared HLSL symbol binding

The runner copies a Shader, Compute shader, and shared include into a temporary Built-in project. On Metal it compiles two named Passes and dispatches one kernel. The shared Pass and kernel use an included static value, struct and typedef, object macro, function macro, and helper containing a local shadow. The second Pass declares and uses its own symbols with the same spellings.

| Profile | Expected GPU readback |
| --- | --- |
| `SharedBinding` Pass | RGBA `17,255,0,255` |
| `IndependentBinding` Pass | RGBA `5,255,0,255` |
| `ObserveBinding` Compute kernel | `29` |

```sh
node tests/unity-hlsl-symbol-binding/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-hlsl-symbol-binding/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-hlsl-symbol-binding/run.cjs /path/to/Unity7 7000.0.0b2
```

To run the actual renamed sources, export the host fixture with `ADA_SYMBOL_BINDING_OUTPUT` and set `ADA_HLSL_SYMBOL_BINDING_FIXTURE` to the export directory. Before starting Unity the runner compares the selected files against the expected rename of `BindingValue`, `BindingPayload`, and `BINDING_SCALE`. The comparison protects the local shadow, unrelated Pass, object macro, typedef name, and comment. The project and Editor log are retained on failure.

A separate negative Compute asset references `KnownBinding + MissingBinding` without includes. The test triggers the negative kernel's deferred compilation and requires an actual Unity compiler error naming `MissingBinding`. The valid Shader and Compute assets are verified separately.
