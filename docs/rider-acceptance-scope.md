# Rider Unity Shader Development 与 Frame Viewer 验收清单

当前对标依据为 JetBrains Rider 2026.3 Help。UnityShaderAda 实现基线为 `release/v0.99.0`。清单记录已可复现的 UnityShaderAda 行为、Rider 同输入对照的实测结果和待验收项。

[JetBrains Unity shader development](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html) · [JetBrains Frame Viewer Tool](https://www.jetbrains.com/help/rider/Frame_Viewer.html) · [历次实现与实测](shader-parity.md)

## Unity Shader Development

用相同 Unity 工程、文件、变体和编辑步骤比较候选、定义位置、诊断范围与改名结果。编辑期验收覆盖 `.shader`、嵌入的 CG/HLSL、共享 `.cginc`／`.hlsl`／`.hlslinc` 及 `.compute`。记录 Unity 版本及实际使用的管线。

| 验收项 | UnityShaderAda 证据 | Rider 同输入验收条件 |
| --- | --- | --- |
| 文件编辑与结构 | 高亮、折叠、注释、括号配对、分层大纲、工作区符号和格式化已有代表性证据。 [符号导航夹具](../tests/unity-shader-symbol-navigation/README.md) · [Allman 格式化记录](shader-parity.md#0320-验收进展) | 同时打开 Shader、include 和 Compute，核对语言行为、面包屑、大纲定位、选区和全文格式化。检查命名空间与类型别名的层级。 |
| 新建模板、片段与颜色 | 已有 Unlit、Surface、Image Effect 模板及导入或读回记录。颜色编辑有 ShaderLab 夹具。 [模板验证](../tests/unity-template-smoke/README.md) · [颜色验证](../tests/unity-color-smoke/README.md) · [Image Effect 记录](shader-parity.md#0560-验收进展) | 在管线和版本适用的工程中创建同类 Shader，验证能导入编译。核对常用片段的光标位置和颜色编辑的源范围。 |
| ShaderLab 代码提示和文档 | 属性、渲染状态、标签、指令补全和悬停已有证据。 [ShaderLab 代码提示](../tests/unity-shaderlab-insight/README.md) | 在属性、Pass 和渲染状态中给出有效候选，并能从命令获取快速文档。 |
| HLSL 语义编辑 | 0.98.0 已验收五个复合实参。0.99.0 在 ShaderLab 与 Compute 通过嵌套返回类型、活动签名、悬停、F12、按重载区分的跨文件引用和重命名，以及内外层歧义定位。 [表达式验收](rider-expression-acceptance.md#0990-嵌套调用验收) · [资源对照](#hlsl-资源对照) | Rider 在原复合表达式的 Compute 对照中，声明跳转与 Unity 实测类型一致。Rider 悬停显示待复核。 [Rider 对照结果](rider-expression-acceptance.md) |
| 变体和关键字 | 图形 API、平台、关键字、互斥状态、上下文和工程重置已有实测。 [平台变体](../tests/unity-variant-platform/README.md) · [关键字冲突](../tests/unity-variant-keyword-conflicts/README.md) · [重置](../tests/unity-variant-project-reset/README.md) | 切换图形 API 与桌面／移动平台，启用或关闭关键字。验证活动分支、失活灰显、候选和诊断同步变化，复核重置与冲突关键字状态。 |
| 共享 include 上下文 | 同一头文件在不同 Shader Pass 和 Compute Kernel 间切换已有宿主及 Unity 读回证据。 [Shader Pass](../tests/unity-computed-pass-owner/README.md) · [Compute Kernel](../tests/unity-compute-include-owner/README.md) | 同一 include 有两个不同宏定义的拥有者。核对自动上下文及点选拥有者后的活动声明、补全、F12 和诊断。 |
| Shader 与 Pass 名称 | `Fallback`、`UsePass` 补全与导航已有宿主证据，引用与改名已有 Unity 复编译记录。 [名称导航](shader-parity.md#050-验收进展) · [引用与改名](shader-parity.md#060-验收进展) | 逐项核对 `Fallback` 和 `UsePass` 的补全、定义、引用和改名。Pass 改名后核查 `UsePass` 中的大小写格式及同名 Pass 隔离。 |
| C# `Shader.Find` | 字面字符串和可解析拼接已有跨语言补全、F12、引用与改名证据。 [Shader.Find 夹具](../tests/unity-csharp-concat-shader-find/README.md) | 使用字面量、拼接以及代表性常量引用比较绑定、引用和改名结果。对不能静态确定的值记录双方实际行为。 |
| 入口、pragma 和项目库 | 已验证入口导航、缺失诊断、编译 pragma 参数、`UNITY_VERSION` 及包路径的代表性场景。 [入口夹具](../tests/unity-shader-pragma-entries/README.md) · [编译 pragma](../tests/unity-compiler-pragma-completion/README.md) · [版本宏](../tests/unity-version-macro/README.md) | 在适用的管线与 Editor 版本核对 `#pragma vertex`、`surface` 和 Compute 入口。验证参数候选、错误范围、`Packages` 至实际包源码的补全与跳转、版本宏提示。 |
| 查找符号、引用和重构 | 工作区符号、全局量、类型、宏和限定重载已有覆盖。 [符号索引](../tests/unity-shader-symbol-navigation/README.md) · [符号绑定](../tests/unity-hlsl-symbol-binding/README.md) · [限定重载](../tests/unity-hlsl-qualified-overloads/README.md) | 跨 include 比较导航、查找引用和重命名。覆盖同名声明、遮蔽与当前变体，核对哪些文件和范围真正被修改。 |

### HLSL 资源对照

**B 已确认结项。** 验收覆盖下表所列资源的方法或成员补全、签名提示及错误定位。0.97.0 有隔离 VS Code 与 Unity 原生回归证据，Rider 2026.3.2 的实测差异见记录。

[B 阶段 Rider 对照与结项记录](rider-resource-acceptance.md)

| 比较场景 | 当前证据和验收判定 |
| --- | --- |
| `Texture2D`／`Texture2DArray` 的 `Sample`、`SampleLevel`、`SampleGrad`、`Load` | 代表性方法候选已确认。Rider 在所测纹理调用中未显示活动参数提示，类型化返回值未接受到对应分量候选。0.97.0 的纹理签名、分量补全和精确诊断已有宿主与原生回归记录。 [纹理采样夹具](../tests/unity-hlsl-texture-sampling/README.md) |
| `StructuredBuffer<T>`／`RWStructuredBuffer<T>` 元素访问 | 两类缓冲区已确认字段补全和 Compute 下标签名。Rider 区分只读与可写返回引用，0.97.0 显示元素类型与 `uint index`。返回引用的展示差异已记录。 [资源夹具](../tests/unity-hlsl-resource/README.md) |
| 后续候选 API | `SampleBias`、`SampleCmp`、`Gather`、`GetDimensions`、Cube/3D 采样、可写纹理和其他缓冲区访问可按独立场景对照。 |

Unity 保存后编译回传、材质和实时预览已有单独的实测记录，继续按本项目的 Unity 集成目标维护。 [Live Testing 与编译回传联测](../tests/unity-live-bridge/README.md)

## Frame Viewer Tool

目标环境是 Windows 上的 Unity。用真实 RenderDoc `.rdc` 捕获对照帧检查与源码调试，调试阶段覆盖顶点和片元。首个原生夹具采用 D3D11 并启用 `#pragma enable_d3d11_debug_symbols`。Windows 原生验证仍按当前优先级暂缓，以下现有证据来自模拟回放和隔离 VS Code。

[JetBrains Frame Viewer Tool](https://www.jetbrains.com/help/rider/Frame_Viewer.html) · [Windows 原生夹具](../tests/renderdoc-native/README.md) · [现有回放及宿主测试](../tools/renderdoc/README.md)

**macOS Frame Viewer 为试验性功能，后续开发暂缓。** Apple Silicon 上的自研 RenderDoc 构建已回放 Metal 和 Vulkan 样例。独立开发分支保留已完成的 Metal Compute 绑定和原生探针验证。 [macOS Frame Viewer 评估](frame-viewer-macos.md)

| 验收项 | UnityShaderAda 0.97.0 证据 | Windows 原生验收条件 |
| --- | --- | --- |
| 打开捕获与事件树 | 模拟覆盖打开、分页、层级、事件 ID、管线和资源摘要、关闭及重开。 | 对照同一捕获中两个已知 draw call 的事件 ID、层级与绑定阶段。关闭、重新打开或换帧后验证当前事件和资源。 |
| Shader 与事件筛选 | 模拟覆盖事件名、事件 ID、仅 draw call、绑定 Shader 名称、入口和资源 ID。 | 在真实帧核对匹配结果、父级保留和清除筛选后的范围。另核对 Rider 按 Shader 来源缩小范围的行为。 |
| 纹理预览与像素 | 模拟覆盖绑定资源、mip／切片、PNG 坐标与 RGBA、原始 GPU 像素读取。当前 PNG 有原生尺寸及体积上限。 | 查看颜色附件实际绑定的 mip 和切片，核对已知像素坐标与数值，并从选中的输出像素启动调试。另核对大尺寸附件上全分辨率选点的行为。 |
| 顶点数据 | 模拟覆盖实例、视图、索引和裁剪空间 `SV_POSITION` 分页。 | 对同一 draw 核对顶点索引、坐标和可用属性。选择指定顶点启动调试，核对同一输入顶点与输出位置，并记录超出当前 `SV_POSITION` 预览的属性差距。 |
| 顶点及片元源码调试 | 模拟覆盖启动两个阶段、输入、变量变化、调用栈、断点、单步及匹配原始工作区文件。 | 两个阶段都映射回原始 `.shader` 或 include，检查可执行行、断点命中、单步、变量值及当前调试事件。无源映射时单独记录回退结果，原始源码调试仍待通过。 |

记录 Rider、VS Code 扩展、Unity、Windows、图形 API、捕获版本与回放模块版本。JetBrains 提醒 RenderDoc 1.34 及以后版本生成的部分快照可能无法在 Rider 打开，遇到兼容问题时可用 1.33 重捕。现有 UnityShaderAda 适配器使用 RenderDoc 1.43 回放 API；对照时先验证两边可回放同一份捕获。

[JetBrains 快照兼容说明](https://www.jetbrains.com/help/rider/Frame_Viewer.html) · [UnityShaderAda 回放适配器](../tools/renderdoc/README.md)

## 剩余功能评估

难度按现有代码的复用程度、改动影响和验收成本评估。优先级按对日常 Unity Shader 编辑的影响排序。同批的独立功能可以分支推进。

| 建议优先级 | 功能 | 难度 | 实现边界与验收依据 |
| --- | --- | --- | --- |
| 下一批 | 手动编译 Compute Kernel | 低 | 复用现有 Kernel 选择、Unity 编译桥接和 Problems 回传。手动命令应在关闭保存后编译时照常工作，并能明确处理多 Kernel 及过期编译结果。 [现有保存后编译入口](../src/unityLiveEditor.ts) |
| 下一批 | 命名空间与 `typedef` 大纲 | 中低 | 在现有大纲上补声明层级和跳转范围。覆盖 Shader 内嵌 HLSL、共享 include 与 Compute 中的嵌套命名空间及类型别名。 [现有大纲](../src/outline.ts) |
| 第二批 | 保存共享 include 后编译所属 Pass／Kernel | 中高 | 复用已有拥有者解析和保存后编译。首批只自动编译能唯一确定或已明确选择的拥有者。验证嵌套 include、多个拥有者、连续保存、旧诊断清理，以及错误定位回实际 include 文件。 [拥有者解析](../src/computedPassOwners.ts) · [Compute 上下文夹具](../tests/unity-compute-include-owner/README.md) |
| 第二批 | C# `Shader.Find` 同文件常量 | 中 | 在既有字面量绑定上支持能静态确定的同文件 `const string` 与常量拼接。先验收 F12 和查找引用。安全重命名需要确认常量还在哪些位置被使用。 [现有 C# 解析](../src/csharpShaderNames.ts) |
| 第二批分组扩大 | 更多纹理与缓冲区语义 | 中至高 | 可先补 `Texture2D`／`Texture2DArray` 的 `SampleBias` 和 `SampleCmp`，再按 `Gather`、`GetDimensions` 和资源类型分组。比较采样器、返回分量、多组参数和 `out` 写入、Cube／3D 坐标与可写资源约束。每组先用 Unity 确认编译行为，再验证补全、签名与诊断范围。原 B 范围已结项。 [B 验收记录](rider-resource-acceptance.md) · [资源签名表](../src/hlslResources.ts) |
| 后续 | `Shader.Find` 跨文件常量、插值及完整 C# 绑定 | 高 | 涉及标识符解析、命名空间、程序集边界、条件编译和项目实际支持的常量表达式。确认要覆盖的工程范围后再选择语义解析方案。跨项目引用与改名需独立验证。 [现有 C# 解析](../src/csharpShaderNames.ts) |
| 后续 | 细粒度格式规则与 `.editorconfig` | 中高 | 先选定缩进、行尾等规则并明确配置优先级，再扩展其他格式规则。验证选区与全文格式化结果一致，重复运行稳定，并保留预处理续行及注释。 [现有格式化器](../src/shaderFormat.ts) |
| 暂缓 | Windows 原生 Frame Viewer 验收 | 中至高 | 已有模拟回放和宿主测试。原生帧检查依赖 Windows Unity 与 RenderDoc 环境。源码映射、两个阶段的断点及单步依赖实帧调试符号，所需修复量要等首次原生复现后确定。 [Windows 验收条件](#frame-viewer-tool) |
| 暂缓 | macOS Frame Viewer 扩展 | 高，依赖后端 | 保留已验证的试验性帧检查。恢复开发后，先验证 `renderdoc_mac` 能捕获 Unity 自身 Metal 路径，再评估着色器反射、源码映射与调试。 [macOS 实测与边界](frame-viewer-macos.md) |

## 执行顺序与完成条件

1. 优先完成 Shader Development 的同夹具对照，把可复现差距写入对应条目。单测、隔离 VS Code 和适用的 Unity 实测继续在独立分支记录，BuiltinExample 保持只读。
2. 帧调试恢复后，在各自的平台和独立测试项目中按对应的原生验收条件推进。
3. 每条验收项记录使用的输入和两边的结果。已验证的本插件能力可进入回归，双方预期场景均达到验收条件时再标记对齐。
