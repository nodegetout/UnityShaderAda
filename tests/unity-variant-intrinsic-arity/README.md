# Unity conditional intrinsic arity

The Shader and Compute fixtures share one HLSL include. In the valid profile, a multiline conditional adds the third argument to `lerp` and a macro supplies all three arguments to `clamp`. The runner compiles and renders a green Shader center pixel `[0, 255, 0, 255]` and reads `1.0` from the Compute kernel.

The runner derives independent negative assets by fixing the profile macro in each source. The malformed Shader excludes the third `lerp` argument. The malformed Compute Shader activates a two-argument `clamp`. Each must report the intrinsic name and an arity diagnostic at the marked source line. The runner requests the invalid Compute kernel so Unity performs lazy compilation.

```sh
npm run compile
node tests/variant-intrinsic-arity-host/run.cjs
node tests/unity-variant-intrinsic-arity/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-variant-intrinsic-arity/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-variant-intrinsic-arity/run.cjs /path/to/Unity7 7000.0.0b2
```

All inputs are staged in a temporary Built-in Metal project.

Unity `2022.3.62f3`, `6000.7.1f1`, and `7000.0.0b2` all passed on Metal. Each reported no matching two-parameter intrinsic for `lerp` at `IntrinsicArityShared.hlsl:8` and for `clamp` at `IntrinsicArityShared.hlsl:15`.
