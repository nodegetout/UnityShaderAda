# Unity native shader diagnostic smoke test

Run with a graphics-capable Unity editor.

~~~sh
tests/unity-shader-diagnostics/run.sh /path/to/Unity 6000.7.1f1
~~~

The runner copies three shaders into a disposable Built-In project. It checks that the named pass compiles with no compiler errors for the control, and that Unity reports errors for the mismatched bracket and the misspelled UnityObjectToClipPso call. Diagnostics are read through ShaderUtil.GetShaderMessages and associated with the intentionally malformed source by line or compiler message. The runner prints the temporary project and editor log paths.
