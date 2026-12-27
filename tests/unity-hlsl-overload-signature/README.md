# Unity HLSL overload selection and default arguments

The Shader and Compute fixtures include the same HLSL declarations in a temporary Built-in project. Both call same-arity overloads with exact `float2`, `float`, and `uint` argument types. The fixture also compares overloaded calls with an omitted default bias and a call supplying an explicit bias.

| GPU readback | Expected values |
| --- | --- |
| `TypeSelection` pixel | `17,29,43,51` |
| `DefaultSelection` pixel | `125,225,150,255` |
| `ObserveOverload` buffer | `17,29,43,51,125,225,150` |

The first pixel covers the three exact one-argument overloads and the two-argument vector overload. The second covers the scalar and vector overloads with the default bias, followed by the scalar overload with explicit bias. This measures Unity's HLSL compiler and GPU behavior for the listed call sites.

```sh
node tests/unity-hlsl-overload-signature/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-hlsl-overload-signature/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-hlsl-overload-signature/run.cjs /path/to/Unity7 7000.0.0b2
```

Use `ADA_HLSL_OVERLOAD_SIGNATURE_OUTPUT` in the VS Code host test to export the three restored sources. Set `ADA_HLSL_OVERLOAD_SIGNATURE_FIXTURE` to that directory when running Unity. The runner verifies all three files byte-for-byte against the original fixture before opening Unity, and uses copies of those exported bytes in the temporary project.
