# Unity Built-in image effect template

Export `BuiltinImageEffect.shader` from the VS Code host and pass the exported file to the native runner.

```sh
node tests/unity-image-effect-builtin/run.cjs /path/to/Unity 6000.7.1f1 /path/to/BuiltinImageEffect.shader
node tests/unity-image-effect-builtin/run.cjs /path/to/Unity2022 2022.3.62f3 /path/to/BuiltinImageEffect.shader -noUpm
```

The runner copies the exported Shader to a temporary Built-in project and verifies that both the export and the copy retain their original bytes. It compiles the `ImageEffect` pass and uses `Graphics.Blit` with red and green textures in linear render targets.

With the Material default of zero strength, the output retains the original color and alpha. At full strength, the red and green inputs become grayscale using Rec. 709 luminance. The expected grayscale channels are 54 and 182, within one byte of rounding tolerance. The alpha channels must remain 64 and 191 respectively.
