# Unity variant groups from pragma includes

Pass A and Pass B both load Shared.hlsl. A loads it with the pragma-aware directive and B uses a regular include. Shared.hlsl contributes ordinary HLSL to both passes, and its FEATURE_ON pragma contributes a variant group to A. This fixture targets Unity with the Caching Shader Preprocessor enabled. [Unity include and include_with_pragmas manual](https://docs.unity3d.com/6000.0/Documentation/Manual/shader-include-directives.html)

## Run

Build the extension first. Run the VS Code host test and Unity GPU test independently.

~~~sh
node tests/unity-pragma-include/run-host.cjs
tests/unity-pragma-include/run.sh /path/to/Unity 6000.7.1f1
~~~

The host runner supports ADA_EXTENSION_ROOT and VSCODE_EXECUTABLE. It uses isolated VS Code profiles and copies only repository fixtures. It checks the same include in both Pass contexts by attempting to select FEATURE_ON, querying completion macros, and resolving the color function at its call site.

The Unity runner imports a fresh Built-In project, compiles both passes, and checks the center RGB pixel with the material keyword set off and on. Pass A should change from red (255, 0, 0) to magenta (255, 0, 255). Pass B should remain green (0, 255, 0) in both cases. The runner prints the project and log paths and requires a graphics-capable Unity session.
