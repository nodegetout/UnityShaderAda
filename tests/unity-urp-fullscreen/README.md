# URP fullscreen shader GPU smoke test

Export the **URP Full Screen Pass Shader** template from UnityShaderAda and pass the exported shader to this runner. The runner copies the file into a disposable Unity project and prints the project and Editor log paths. On failure it keeps the project and log for inspection. It needs a graphics device and forces Metal on macOS.

```sh
bash tests/unity-urp-fullscreen/run.sh /path/to/Unity 6000.7.1f1 /path/to/UrpFullscreen.shader
```

The runner defaults to URP 17.7.0 for Unity 6000.7.1f1 and 7000.0.0b2 and URP 14.0.12 for Unity 2022.3.62f3, matching the locally installed packages. Provide a fourth argument to select a different compatible package version.

The Editor activates URP, imports the expected shader, and compiles its named `Fullscreen` pass. An SRP Blitter command binds `_BlitTexture` and draws a two-color texture into a linear RGBA render target. GPU readback verifies both colors at the default strength of zero, halfway to Rec.709 luminance at strength 0.5, and fully grayscale at strength 1. The source alpha is checked throughout. The smoke test uses the [SRP Blitter API](https://docs.unity3d.com/Packages/com.unity.render-pipelines.core@14.0/api/UnityEngine.Rendering.Blitter.html) directly. It exercises the pass and its input binding independently of how a camera Renderer Feature is configured.

A successful run logs the graphics backend, all six sampled RGBA pixels, and `UNITY_URP_FULLSCREEN_PASS <editor-version> <urp-version>`. The shell runner verifies the marker, the Editor exit code, and byte-for-byte equality of the imported shader and input before deleting the successful temporary project.

## Recorded results

The shader exported by VS Code rendered successfully on macOS Metal with Unity 6000.7.1f1 and Unity 7000.0.0b2, both using bundled URP 17.7.0. At full strength the left and right RGB values were approximately 0.322 and 0.373 respectively, with the original alphas of 0.749 and 0.349. The staged shader matched the export byte for byte.

Unity 2022.3.62f3 ships URP 14.0.12 in the tested installation. Its Intel Package Manager executable could not start on the Apple Silicon test machine, so this run did not reach shader import or pixel verification.

A follow-up Unity 2022 batch probe with `-noUpm` reached Editor code, but `PackageInfo.FindForAssetPath` found neither the URP `ShaderLibrary/Core.hlsl` nor the SRP Core `Runtime/Utilities/Blit.hlsl`. That mode did not make the bundled packages available to the temporary project.
