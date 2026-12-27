# Unity compiler pragma parameters

The Built-in shader's `OnlyRenderers` Pass uses `#pragma target 3.0`, conditional `#pragma target 4.5 PRAGMA_HIGH`, and `#pragma require integers : PRAGMA_HIGH`. It also lists Metal and Vulkan in `#pragma only_renderers`. The runner toggles the local keyword, reads a blue or green verification pixel, and reads `SHADER_TARGET` from a second pixel. The `ExcludeGles` Pass uses `#pragma exclude_renderers gles3` and renders red on Metal.

The Compute fixture uses `#pragma target 4.5` and `#pragma require compute`, then verifies the dispatch writes `23`. It reports compiler warnings. All fixtures run in a temporary project.

```sh
npm run compile
node tests/compiler-pragma-completion-host/run.cjs
node tests/unity-compiler-pragma-completion/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-compiler-pragma-completion/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-compiler-pragma-completion/run.cjs /path/to/Unity7 7000.0.0b2
```

This fixture exercises only Metal. The expected pragma syntax is described in the [Unity shader model and GPU feature reference](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-ShaderCompileTargets.html) and the [Unity graphics API reference](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-ShaderCompilationAPIs.html).

## Observed results

Unity `2022.3.62f3`, `6000.7.1f1`, and `7000.0.0b2` passed with identical Metal readbacks. `OnlyRenderers` returned blue with `SHADER_TARGET = 30` and green with `SHADER_TARGET = 45`; `ExcludeGles` returned red. The runner asserts those values. Compute wrote `23` on all three versions. Each compiler warned that `compute` is already enabled for Compute Shaders and that the requirement list was empty after removing the redundant feature.
