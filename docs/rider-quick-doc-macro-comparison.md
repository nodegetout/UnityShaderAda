# Rider 快速文档与平台宏对照

使用 macOS 上的 Rider 2026.3.2 和 Unity 6000.7.1f1 临时解决方案。将 VS Code 宿主保存后的 ShaderLab 夹具，以及共享 `PlatformReturns.hlsl`、Shader 和 Compute 拥有者加入临时解决方案。测试前后核对了四份文件的内容。

| 场景 | Rider 实测 | UnityShaderAda 1.0.1 |
| --- | --- | --- |
| ShaderLab `Blend` | 光标置于第 11 行的 `Blend`，按 `Ctrl+J` 打开快速文档。弹窗显示指令名和 Unity 手册链接。 | VS Code 悬停返回语法示例、摘要和 Unity 手册链接。 |
| ShaderLab `AlphaToMask` | 在第 14 行确认光标位于指令内，重复快速文档操作时未取得可读正文。该结果只记录此夹具中的观察。 | VS Code 悬停说明 MSAA 中的 alpha-to-coverage，并提供手册链接。 |
| 共享 HLSL 平台宏 | Auto 上下文中将第 3 行的条件暂改为 `defined(SHADER_API_VUL)`，触发 Basic Completion 后用 Tab 接受，实际写入 `SHADER_API_VULKAN`。`SHADER_API_WEBG` 前缀的同样操作只插入空白。测试后恢复源码。 | 已在共享 include 的 Auto、Shader Pass 与 Compute Kernel 上下文确认 `SHADER_API_VULKAN` 候选，也覆盖 Metal 和 D3D11 编辑投影。 |
| ShaderLab 结构导航 | 在 `Blend SrcAlpha Zero` 上可见 `Shader → SubShader → Pass "PREVIEW" → Blend` 面包屑。 | 文档符号树在这里止于 Pass，渲染状态没有对应节点。 |

开发差距是渲染状态的面包屑定位。已取得证据的 Vulkan 候选和 `Blend` 快速文档进入回归记录。其他指令、平台候选和 HLSL 符号文档继续按清单核对。

[ShaderLab 夹具](../tests/unity-shaderlab-insight/README.md) · [共享 HLSL 夹具](../tests/unity-hlsl-platform-returns/README.md) · [Rider 帮助](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html)
