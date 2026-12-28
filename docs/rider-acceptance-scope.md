# Rider Unity Shader Development 与 Frame Viewer 验收清单

当前对标依据为 JetBrains Rider 2026.3 Help。UnityShaderAda 实现基线为 `release/v1.0.5`。清单记录已可复现的 UnityShaderAda 行为、Rider 同输入对照的实测结果和待验收项。

[JetBrains Unity shader development](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html) · [JetBrains Frame Viewer Tool](https://www.jetbrains.com/help/rider/Frame_Viewer.html) · [历次实现与实测](shader-parity.md)

## Unity Shader Development

用相同 Unity 工程、文件、变体和编辑步骤比较候选、定义位置、诊断范围与改名结果。编辑期验收覆盖 `.shader`、嵌入的 CG/HLSL、共享 `.cginc`／`.hlsl`／`.hlslinc` 及 `.compute`。记录 Unity 版本及实际使用的管线。

| 验收项 | UnityShaderAda 证据 | Rider 同输入验收条件 |
| --- | --- | --- |
| 文件编辑与结构 | 高亮、折叠、注释、括号配对、分层大纲、工作区符号和格式化已有代表性证据。1.0.2 补齐渲染状态及 Stencil 参数的大纲和面包屑。 [渲染状态对照](rider-quick-doc-macro-comparison.md) · [符号导航夹具](../tests/unity-shader-symbol-navigation/README.md) · [Allman 格式化记录](shader-parity.md#0320-验收进展) | 同时打开 Shader、include 和 Compute，核对语言行为、面包屑、大纲定位、选区和全文格式化。检查命名空间与类型别名的层级。 |
| 新建模板、片段与颜色 | 已有 Unlit、Surface、Image Effect 模板及导入或读回记录。颜色编辑有 ShaderLab 夹具。 [模板验证](../tests/unity-template-smoke/README.md) · [颜色验证](../tests/unity-color-smoke/README.md) · [Image Effect 记录](shader-parity.md#0560-验收进展) | 在管线和版本适用的工程中创建同类 Shader，验证能导入编译。核对常用片段的光标位置和颜色编辑的源范围。 |
| ShaderLab 代码提示和文档 | 1.0.1 验收了 Pass 名称、SubShader LOD、AlphaToMask 和双面 Stencil 指令的悬停，以及 AlphaToMask 补全。 [ShaderLab 代码提示](../tests/unity-shaderlab-insight/README.md) | Rider 实测 `Blend` 快速文档显示指令名和 Unity 手册链接。`AlphaToMask` 未取得可读正文。 [同夹具对照](rider-quick-doc-macro-comparison.md) |
| HLSL 语义编辑 | 0.98.0 已验收五个复合实参。0.99.0 在 ShaderLab 与 Compute 通过嵌套返回类型、活动签名、悬停、F12、按重载区分的跨文件引用和重命名，以及内外层歧义定位。 [表达式验收](rider-expression-acceptance.md#0990-嵌套调用验收) · [资源对照](#hlsl-资源对照) | Rider 在原复合表达式的 Compute 对照中，声明跳转与 Unity 实测类型一致。Rider 悬停显示待复核。 [Rider 对照结果](rider-expression-acceptance.md) |
| 变体和关键字 | 图形 API、平台、关键字、互斥状态、上下文和工程重置已有实测。1.0.1 增加条件指令中的编译器宏候选。 [平台变体](../tests/unity-variant-platform/README.md) · [平台宏补全](../tests/unity-hlsl-platform-returns/README.md) · [关键字冲突](../tests/unity-variant-keyword-conflicts/README.md) · [重置](../tests/unity-variant-project-reset/README.md) | 切换图形 API 与桌面／移动平台，启用或关闭关键字。验证活动分支、失活灰显、候选和诊断同步变化，复核重置与冲突关键字状态。 |
| 共享 include 上下文 | 同一头文件在不同 Shader Pass 和 Compute Kernel 间切换已有宿主及 Unity 读回证据。 [Shader Pass](../tests/unity-computed-pass-owner/README.md) · [Compute Kernel](../tests/unity-compute-include-owner/README.md) | 同一 include 有两个不同宏定义的拥有者。核对自动上下文及点选拥有者后的活动声明、补全、F12 和诊断。 |
| Shader 与 Pass 名称 | `Fallback`、`UsePass` 补全与导航已有宿主证据，引用与改名已有 Unity 复编译记录。 [名称导航](shader-parity.md#050-验收进展) · [引用与改名](shader-parity.md#060-验收进展) | 逐项核对 `Fallback` 和 `UsePass` 的补全、定义、引用和改名。Pass 改名后核查 `UsePass` 中的大小写格式及同名 Pass 隔离。 |
| C# `Shader.Find` | 支持编译期可求值的实参，核对已生成的 Editor／Player 编译上下文，对共享常量保留其他用途。 [Shader.Find 夹具](../tests/unity-csharp-shader-symbols/README.md) | 使用字面量、拼接以及代表性常量引用比较绑定、引用和改名结果。对不能静态确定的值记录双方实际行为。 |
| 入口、pragma 和项目库 | 已验证入口导航、缺失诊断、编译 pragma 参数、`UNITY_VERSION` 及包路径的代表性场景。 [入口夹具](../tests/unity-shader-pragma-entries/README.md) · [编译 pragma](../tests/unity-compiler-pragma-completion/README.md) · [版本宏](../tests/unity-version-macro/README.md) | 在适用的管线与 Editor 版本核对 `#pragma vertex`、`surface` 和 Compute 入口。验证参数候选、错误范围、`Packages` 至实际包源码的补全与跳转、版本宏提示。 |
| 查找符号、引用和重构 | 工作区符号、全局量、类型、宏和限定重载已有覆盖。 [符号索引](../tests/unity-shader-symbol-navigation/README.md) · [符号绑定](../tests/unity-hlsl-symbol-binding/README.md) · [限定重载](../tests/unity-hlsl-qualified-overloads/README.md) | 跨 include 比较导航、查找引用和重命名。覆盖同名声明、遮蔽与当前变体，核对哪些文件和范围真正被修改。 |

### HLSL 资源对照

**B 已确认结项。** 验收覆盖下表所列资源的方法或成员补全、签名提示及错误定位。0.97.0 有隔离 VS Code 与 Unity 原生回归证据，Rider 2026.3.2 的实测差异见记录。

[B 阶段 Rider 对照与结项记录](rider-resource-acceptance.md)

| 比较场景 | 当前证据和验收判定 |
| --- | --- |
| `Texture2D`／`Texture2DArray` 的 `Sample`、`SampleLevel`、`SampleGrad`、`Load` | 代表性方法候选已确认。Rider 在所测纹理调用中未显示活动参数提示，类型化返回值未接受到对应分量候选。0.97.0 的纹理签名、分量补全和精确诊断已有宿主与原生回归记录。 [纹理采样夹具](../tests/unity-hlsl-texture-sampling/README.md) |
| `StructuredBuffer<T>`／`RWStructuredBuffer<T>` 元素访问 | 两类缓冲区已确认字段补全和 Compute 下标签名。Rider 区分只读与可写返回引用，0.97.0 显示元素类型与 `uint index`。返回引用的展示差异已记录。 [资源夹具](../tests/unity-hlsl-resource/README.md) |
| 扩展资源 API | 1.0.4 的编辑器和 Unity 验收覆盖 1D、MSAA、按通道 Gather、其他采样纹理与泛型 raw buffer。Rider 的逐方法对照仍待复核。 [资源矩阵](../tests/unity-hlsl-resource-api/README.md) |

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

## 1.0.0 验收

| 项目 | 验收范围与结果 |
| --- | --- |
| Unity 编译入口 | 手动 Compute Kernel 编译在保存后编译关闭时仍可用。保存共享 include 可编译唯一或明确选择的 Pass／Kernel。Unity 6.7 与 Unity 7 Beta 回传物理头文件的错误并验证修正后清理。 [联测记录](../tests/unity-live-bridge/README.md) |
| C# `Shader.Find` | Unity Editor 编译上下文下，Roslyn 校验命名空间、程序集和条件编译符号，求值同文件和跨文件常量、字面量拼接及 C# 10 常量插值。真实 Unity 和隔离 VS Code 验证定义、引用、补全及重命名保护。 [C# 夹具](../tests/unity-csharp-shader-symbols/README.md) |
| 资源 API | 新增方法及资源类型的补全、签名与诊断，结构化缓冲区下标签名显示读写差异。Unity 6.7 与 7 Beta 的 Metal 后端各通过 90 个预期编译结果。 [资源矩阵](../tests/unity-hlsl-resource-api/README.md) |
| 大纲与格式化 | 命名空间、重新打开的命名空间及 `typedef` 具有实际声明范围与层级。验收全文、选区、缩进、花括号、赋值空格和 `.editorconfig`，Unity 编译及运行格式化后的 Shader 与 Compute。 [配置规则](shader-formatting.md) |
| HLSL 语义覆盖 | 宏拼接、平台条件、Shader 关键字和 Compute Kernel 宏改变的嵌套返回类型已通过隔离 VS Code。Unity 2022.3、6.7 和 7 Beta 的 Metal 实测读回一致。Rider 同场景已复测，本机缺少可读悬停弹窗证据。 [平台返回类型夹具](../tests/unity-hlsl-platform-returns/README.md) |

## 1.0.1 验收

| 项目 | 验收范围与结果 |
| --- | --- |
| ShaderLab 文档与补全 | 隔离 VS Code 验证悬停范围、双面 Stencil 值及 AlphaToMask 补全。宿主保存后的同一份 Shader 在 Unity 6.7 和 Unity 7 Beta Metal 上编译并读回两种变体颜色。Rider 文档弹窗待复核。 [复现步骤](../tests/unity-shaderlab-insight/README.md) |
| Unity 编译器宏补全 | 条件指令采用已有的图形 API、平台、阶段与编译器宏目录提供候选。隔离 VS Code 在共享 include 中切换 Shader Pass、Compute Kernel、Metal 和 D3D11，核对候选和活动重载。Unity 原生 Metal 读回覆盖 Shader 与 Compute。Rider 侧已有公开文档，同夹具候选弹窗待复核。 [复现步骤](../tests/unity-hlsl-platform-returns/README.md) · [Rider 宏补全文档](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html) |

## 1.0.2 验收

- Rider 同一份 ShaderLab 与共享 HLSL 夹具确认了 `Blend` 快速文档、`Blend` 面包屑及 `SHADER_API_VULKAN` 实际插入。更广的宏候选范围和 HLSL 符号文档待核对。 [同夹具对照](rider-quick-doc-macro-comparison.md)
- UnityShaderAda 新增 ShaderLab 渲染状态文档符号。隔离 VS Code 验证同一行相邻指令、Stencil 子节点、关键字定位和操作数范围。Unity 6.7 和 7 Beta Metal 编译宿主保存的文件并读回两种变体颜色。 [VS Code 与 Unity 复现](../tests/unity-shaderlab-insight/README.md#102-渲染状态大纲与面包屑)

## 1.0.3 验收

- 使用原共享 HLSL 夹具确认了 Rider 的对象式宏展开预览、类型别名和函数重载快速文档。Vulkan 宏候选在 Shader Pass 和 Compute 文件拥有者下均实测可插入。Rider 的逐 Kernel 切换留待验证。 [Rider 同输入结果](rider-shared-hlsl-quick-documentation.md)
- UnityShaderAda 在隔离 VS Code 验证宏展开、别名底层类型、完整函数签名与来源，覆盖 Metal／D3D11 编辑投影、Shader 关键字和两个 Compute Kernel。Unity 2022.3、6.7、7 Beta 的 Metal 原生测试通过同一份夹具验证编译和读回。 [实机复现](../tests/unity-hlsl-platform-returns/README.md#103-共享-hlsl-快速文档)

## 1.0.4 验收

| 项目 | 验收结果 | 支持边界 |
| --- | --- | --- |
| HLSL 宏与复杂语义 | ShaderLab、Compute 和共享 include 验证定参宏拼接浮点 token、按声明及重定义顺序展开、嵌套调用选型、按重载区分的引用与改名。Metal 原生读回覆盖 Unity 2022.3、6.7 和 7 Beta。Unity 6.7 两种精度模型验证 `CGPROGRAM`、裸 `HLSLPROGRAM` 与 Compute 的不同重载选择。 [宏实参宿主夹具](../tests/unity-hlsl-nested-overloads/README.md) · [宏与精度实测](../tests/unity-macro-operators/README.md) | Unity Metal 拒绝可变参数宏。编辑器精确标记已知活动定义的省略号。对不能确定的宏定义、编译器模式和平台类型保留未解析状态。全工程引用与重命名要求绑定在可能的上下文中一致。 |
| 资源 API | 方法补全、活动参数和诊断共用资源表。新增按通道 Gather、MSAA 样本索引与 1D 采样，支持 DXC 泛型 Load／Store 的显式元素类型及 Store 类型推断。三个 Unity 版本各验收 127 个 Metal 编译场景，覆盖正例与预期诊断。 [资源矩阵](../tests/unity-hlsl-resource-api/README.md) | 默认 Metal 路径拒绝泛型 raw buffer。启用 `#pragma use_dxc` 后，已验证向量、结构体和数组的加载与存储。Metal 仍拒绝泛型 Load 的 status 重载与部分比较 Gather，DXIL 的可用性见矩阵。 |
| C# 与跨语言改名 | Unity 6.7 Bee 和 Unity 7 Beta MSBuild 的 Editor／macOS Player 编译输入都已实测。已验证同文件常量、跨程序集值、常量拼接与插值，改名后重新编译并确认 Shader 查找。 [跨语言验证](../tests/unity-csharp-shader-symbols/README.md) | 运行时值及缺少编译输入的配置需单独核对。对已解析但跨配置不一致、只读或生成的调用停止改名。 |

## 1.0.5 验收

- C# 编译图增加 Unity 2022.3 的旧 Bee Player 命名。隔离 VS Code 使用安装包验证 Player 专属调用的 F12、引用和改名，并由真实 Unity 复编译 Editor 与 macOS Player 脚本。 [跨语言夹具](../tests/unity-csharp-shader-symbols/README.md)
- Unity 7 的 MSBuild 引用命中共享缓存时，沿编译图找到实际项目程序集。夹具把程序集引用保存为独立的缓存副本，验证未保存的跨程序集常量改动仍能更新导航。 [跨语言夹具](../tests/unity-csharp-shader-symbols/README.md)
- HLSL 使用声明位置的宏值解析 `typedef` 和结构字段。ShaderLab 和 Compute 的共享头文件夹具覆盖宏类型别名及重载导航与改名，Unity Metal 读回和隔离 VS Code 验证实际绑定。 [宏实参夹具](../tests/unity-hlsl-nested-overloads/README.md#104-宏实参与精度)

## 执行顺序与完成条件

1. 优先完成 Shader Development 的同夹具对照，把可复现差距写入对应条目。单测、隔离 VS Code 和适用的 Unity 实测继续在独立分支记录，BuiltinExample 保持只读。
2. 帧调试恢复后，在各自的平台和独立测试项目中按对应的原生验收条件推进。
3. 每条验收项记录使用的输入和两边的结果。已验证的本插件能力可进入回归，双方预期场景均达到验收条件时再标记对齐。
