# HLSL output arguments

The positive fixtures pass writable locals, a unique `.xy` swizzle, and writable `sincos` output parameters. The Unity runner compiles pass `OutputA`, verifies its green center pixel `[0, 255, 0, 255]`, and dispatches `CSMain` to verify its output is exactly `1.0`.

Five separate negative shaders exercise a literal `out` argument, an expression passed to `inout`, a const local, a repeated-component swizzle, and a literal `sincos` output. The runner requires a Unity compiler error near each marked call and checks for an assignability or overload diagnostic.

Run from the repository root with an installed Editor and a compute-capable graphics device.

```sh
node tests/unity-hlsl-output-arguments/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-hlsl-output-arguments/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
```
