# Unity renderer pragma matrix

The runner creates a temporary Built-in project with one Shader per directive profile. On Metal it records shader support, named Pass lookup, synchronous compilation, compiler diagnostics, and center pixel when the Pass is available.

```sh
npm run compile
node tests/renderer-pragma-preview-host/run.cjs
node tests/unity-renderer-pragma-preview/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-renderer-pragma-preview/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-renderer-pragma-preview/run.cjs /path/to/Unity7 7000.0.0b2
```

All three listed Metal versions agreed except where noted. Available rows rendered RGBA `0,255,0,255`. Unavailable rows had no supported named Pass and reported no compiler error.

| Profile | Metal result |
| --- | --- |
| No filter, only Metal, only Metal plus Vulkan, or exclude GLES3 | Available |
| Only Vulkan or exclude Metal | Unavailable |
| Only Metal plus Vulkan, then exclude Metal | Unavailable |
| Exclude Metal, then only Metal plus Vulkan | Available |
| Only Metal, then only Vulkan | Unavailable |
| Only Vulkan, then only Metal | Available |
| Exclude Metal and exclude GLES3, in either order | Unavailable |
| Only Vulkan in a local macro condition | Available for zero, unavailable for one |
| Only Vulkan in a pragma-aware local header | Unavailable |
| Same header through ordinary include | Unavailable in 2022.3, available in 6.7 and 7 Beta |

The cases exercise Built-in vertex/fragment programs and project-local includes. The active backend in every run was Metal.
