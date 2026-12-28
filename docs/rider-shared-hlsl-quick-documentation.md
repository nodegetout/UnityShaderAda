# Rider 共享 HLSL 快速文档对照

使用 Rider 2026.3.2、Unity 6000.7.1f1 临时解决方案和仓库的 `PlatformReturns.hlsl`、Shader、Compute 夹具。在 Rider 的 Shader 中从 include 跳到共享头文件后，Context 菜单列出了 Shader 与 Compute 两个拥有者。

| 位置 | Rider 实测 |
| --- | --- |
| `#if ADA_USE_WIDE` | Quick Documentation 显示定义 `ADA_USE_WIDE ADA_JOIN(ADA_, WIDE)` 和 Expansion Preview。Auto 和默认非 Metal 分支显示 `0`，选定 Metal Pass 后显示 `1`。在宏替换列表中的 `ADA_JOIN` 上没有取得可读弹窗。 |
| 两个分支中的 `Shape` | 显示 `typedef`、普通分支的 `float Shape` 和 Metal 分支的 `float2 Shape`，两者都包含命名空间及文件名。Metal 分支还显示 `vector<float, 2>`。 |
| 活动分支的 `Platform::Pick(...)` | 普通分支显示 `ScalarResult Pick(float scalarValue)`，Metal Pass 显示 `VectorResult Pick(float2 vectorValue)`，两者都包含 `Platform` 及源文件。 |
| `#if defined(SHADER_API_VUL)` | 分别选择 `PlatformReturns.shader:8` 和 `PlatformReturns.compute`，Basic Completion 后用 Tab 均实际插入 `SHADER_API_VULKAN`。本次 Rider 菜单在 Compute 文件层级提供拥有者。 |

完成对照后将临时前缀恢复为 `SHADER_API_METAL`，三个夹具逐字节与仓库原件一致。

[共享 HLSL 夹具与原生复现](../tests/unity-hlsl-platform-returns/README.md) · [Rider 快速文档](https://www.jetbrains.com/help/rider/Coding_Assistance__Quick_Documentation.html) · [Rider 上下文与平台宏](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html)
