# Unity variant groups from pragma includes

Pass A and Pass B both load Shared.hlsl. A loads it with the pragma-aware directive and B uses a regular include. Shared.hlsl contributes HLSL to both passes, and its FEATURE_ON pragma contributes a variant group to A. In Unity 2022.3.62f3 Metal it also contributes a variant group to B. The Caching Shader Preprocessor was enabled on both tested Editors. [Unity include and include_with_pragmas manual](https://docs.unity3d.com/6000.0/Documentation/Manual/shader-include-directives.html)

## Run

Build the extension first. Run the VS Code host test and Unity GPU test independently.

~~~sh
node tests/unity-pragma-include/run-host.cjs
UNITY_EDITOR_VERSION=2022.3.62f3 node tests/unity-pragma-include/run-host.cjs
tests/unity-pragma-include/run.sh /path/to/Unity 6000.7.1f1
tests/unity-pragma-include/run.sh /path/to/Unity-2022 2022.3.62f3 -noUpm
~~~

The host runner supports ADA_EXTENSION_ROOT and VSCODE_EXECUTABLE. It uses isolated VS Code profiles and copies only repository fixtures. It checks the same include in both Pass contexts by attempting to select FEATURE_ON, querying completion macros, and resolving the color function at its call site.

The Unity runner imports a fresh project, compiles both passes, and checks the center RGB pixel with the material keyword set off and on.

| Editor | A off | A on | B off | B on |
| --- | --- | --- | --- | --- |
| 6000.7.1f1 | 255,0,0 | 255,0,255 | 0,255,0 | 0,255,0 |
| 7000.0.0b2 | 255,0,0 | 255,0,255 | 0,255,0 | 0,255,0 |
| 2022.3.62f3 | 255,0,0 | 255,0,255 | 0,255,0 | 0,255,255 |

The runner prints the project and log paths and requires a graphics-capable Unity session. [Native version controls](../unity-pragma-include-version-controls/README.md)
