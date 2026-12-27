# URP fullscreen shader GPU smoke test

Export the **URP Fullscreen Shader** template from UnityShaderAda and pass the exported shader to this runner. The runner copies the file into a disposable Unity project and prints the project and Editor log paths. It needs a graphics device and forces Metal on macOS.

```sh
bash tests/unity-urp-fullscreen/run.sh /path/to/Unity 6000.7.1f1 /path/to/UrpFullscreen.shader
```

The runner defaults to URP 17.7.0 for Unity 6000.7.1f1 and 7000.0.0b2 and URP 14.0.12 for Unity 2022.3.62f3, matching the locally installed packages. Provide a fourth argument to select a different compatible package version.

The Editor activates URP, imports the expected shader, and compiles its named `Fullscreen` pass. An SRP Blitter command binds `_BlitTexture` and draws a two-color texture into a linear RGBA render target. GPU readback verifies both colors at the default strength of zero, halfway to Rec.709 luminance at strength 0.5, and fully grayscale at strength 1. The source alpha is checked throughout. The smoke test uses the [SRP Blitter API](https://docs.unity3d.com/Packages/com.unity.render-pipelines.core@14.0/api/UnityEngine.Rendering.Blitter.html) directly. It exercises the pass and its input binding independently of how a camera Renderer Feature is configured.

A successful run logs the graphics backend, all six sampled RGBA pixels, and `UNITY_URP_FULLSCREEN_PASS <editor-version> <urp-version>`. The shell runner verifies the marker as well as the Editor exit code.
