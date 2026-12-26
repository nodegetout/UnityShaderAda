# HLSL swizzles

The positive Shader and Compute fixtures use vector swizzles in the `xyzw` and `rgba` families, repeated reads, a two-component write, and both zero-based and one-based matrix swizzles. The Unity runner synchronously compiles pass `SwizzleA`, verifies a green center pixel `[0, 255, 0, 255]`, and reads `1.0` from `CSMain`.

The negative shaders require an error near each marked expression for vector or matrix bounds, mixed coordinate families, a vector swizzle longer than four components, and repeated components in vector and matrix writes. The probes print `ACCEPT` or `REJECT`. Unity 2022.3, 6.7, and 7 Beta accepted scalar `.xxxx` and `float1x3._m00_m02` and rejected scalar `.y` and `float1x3._m10`. The runner asserts those observed results and reports the chained writes `lanes.xx.xy` and `lanes.xx.x` and the parenthesized write `(lanes.xx)` for calibration.

Run from the repository root with an installed Editor and a compute-capable graphics device.

```sh
node tests/unity-hlsl-swizzles/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-hlsl-swizzles/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
```
