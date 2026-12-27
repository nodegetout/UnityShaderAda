# Unity HLSL qualified overloads across variants

The shared Shader and Compute sources compile in temporary Built-in projects on Metal. Both select a computed include using `MODE`. The two headers define the same qualified scalar and vector overloads with distinct behavior. Compute has one physical call site per overload, shared by both kernels.

| Profile | Scalar and vector readback |
| --- | --- |
| Original `VariantA` and `VariantB` | 17, 19 in each Pass |
| `VariantA` with its temporary equivalent `#define MODE 1` | 17, 19 |
| `VariantB` with its temporary equivalent `#define MODE 2` | 29, 31 |
| `KernelA` with pragma `MODE=1` | 17, 19 |
| `KernelB` with pragma `MODE=2` | 29, 31 |

The Shader encodes scalar and vector values in red and green, with blue 0 and alpha 255. The original Shader renders from its default header. For the second Shader run, the runner inserts equivalent definitions below the `//!` markers in a temporary copy. Compute uses its real kernel pragma definitions throughout.

```sh
node tests/unity-hlsl-qualified-variant/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-hlsl-qualified-variant/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-hlsl-qualified-variant/run.cjs /path/to/Unity7 7000.0.0b2
```

Set `ADA_HLSL_QUALIFIED_VARIANT_FIXTURE` to the flat four-source host export to verify byte identity with the restored baseline and recompile the actual exported bytes.
