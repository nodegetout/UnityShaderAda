# HLSL variant diagnostics

The Shader passes and Compute kernels share `DiagnosticContext.hlsl`. First defines `DIAG_FIRST` and reads `firstOnly`. Second and both Compute kernels leave it unread. The default variant reads the initializer of `chosen`; `DIAG_ALT` overwrites it first. The unused `invariantUnused` declaration appears in every context.

Run the native fixture from the repository root.

```sh
node tests/unity-hlsl-variant-diagnostics/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-hlsl-variant-diagnostics/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
```

The runner imports the fixtures into a temporary project and requires these exact Shader center pixel and Compute readback results.

| Shader Pass | `DIAG_ALT` | RGBA |
| --- | --- | --- |
| First | Off | `[255, 0, 255, 255]` |
| First | On | `[255, 255, 255, 255]` |
| Second | Off | `[0, 0, 255, 255]` |
| Second | On | `[0, 255, 255, 255]` |

`DefaultKernel` writes `0.25` and `AlternateKernel`, defined with `DIAG_ALT=1`, writes `0.75`.
