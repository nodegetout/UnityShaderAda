# HLSL built-in acceptance

Build the extension with the repository's npm build command, then run the VS Code host smoke test.

~~~sh
node tests/unity-hlsl-builtins/run.cjs
~~~

Use VSCODE_EXECUTABLE to override the VS Code executable. The runner opens a fresh VS Code profile and extension directory and generates a disposable Built-In project. For a subsequent real Unity compile in the same disposable project, pass the Unity executable and set UNITY_EDITOR_VERSION if the editor differs from 6000.7.1f1.

~~~sh
node tests/unity-hlsl-builtins/run.cjs /path/to/Unity
~~~

The host checks intrinsic and semantic hover, active signature parameters for lerp and dot, the lerp snippet's replacement range and tab stop, a warning on the incorrect call, and lack of intrinsic hover and arity warnings for the macro-shadowed call. It completes the incorrectly authored shader using the lerp snippet, fills the three arguments, and saves the result as BuiltinFixed.shader. The Unity phase requires successful shader passes in the original, fixed, and macro-shadowed shaders. It expects the separate bad shader to produce a real compiler error mentioning lerp.

The runner removes the project and profiles on success and prints their retained location on failure. The Unity phase needs a graphics-capable editor session and runs without -nographics.
