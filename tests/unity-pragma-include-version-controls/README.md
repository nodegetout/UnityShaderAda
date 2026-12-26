# Unity pragma include version controls

Run this probe with local graphics-capable Unity 2022.3 and Unity 6.7 editors. Each case gets a fresh Built-In project and a single shader asset.

~~~sh
tests/unity-pragma-include-version-controls/run.sh /path/to/2022.3/Unity 2022.3.62f3
tests/unity-pragma-include-version-controls/run.sh /path/to/6.7/Unity 6000.7.1f1
~~~

An optional third argument limits the run to one case.

| Case | Shader |
| --- | --- |
| mixed | A loads Shared.hlsl via include_with_pragmas. B loads the same file via regular include. |
| ordinary-only | B is the sole pass and loads Shared.hlsl via regular include. |
| different-file | A loads Shared.hlsl via include_with_pragmas. B loads a byte-identical copy via regular include. |
| reversed | B precedes A. They use the same file and directives as mixed. |

The probe checks A is red with the keyword off and magenta with it on. It checks B is green with the keyword off and reports B's measured RGB with the keyword on. The log includes Unity version, graphics API, local keyword validity, requested state, actual material state, and pass name and index. The non-asserted result for B with the keyword on is the value under investigation.

[Unity 2022.3 LocalKeyword API](https://docs.unity3d.com/2022.3/Documentation/ScriptReference/Rendering.LocalKeyword.html)
