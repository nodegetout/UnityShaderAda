# Native Unity Metal platform macro probe

Run on a Mac with a Metal-capable graphics device. The runner creates a disposable Built-In project and prints the project and log paths.

~~~sh
tests/unity-variant-platform/run.sh /path/to/Unity 6000.7.1f1
~~~

The fixture explicitly includes UnityCG.cginc in CGPROGRAM and uses a fragment shader to encode macro presence in RGBA. Red reports SHADER_API_DESKTOP, green reports SHADER_API_MOBILE, blue reports SHADER_STAGE_FRAGMENT, and alpha reports SHADER_API_METAL. Each channel is either 0 or 255. The harness checks that Unity is using Metal, that the pass compiles, and that a valid pixel was read. It prints the active build target and the observed bits.

For the macOS desktop Metal case, the hypothesis is desktop=1, mobile=0, fragment=1, and Metal=1. The fixture records the platform-specific combination for native verification.

[Unity built-in shader defines](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Rendering.BuiltinShaderDefine.html) · [Unity stage macro definitions](https://docs.unity3d.com/2018.3/Documentation/Manual/SL-BuiltinMacros.html)
