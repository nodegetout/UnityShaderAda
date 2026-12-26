# UnityShaderAda 开发计划

**目标**：在 VS Code 中为 Unity 2019.4 及以后版本的手写 Shader 提供接近 Rider 的编辑体验。首版交付一个可安装的 VSIX。开发者打开现有工程后，可以从 Pass 的 `#pragma vertex` 跳到入口函数，再从函数调用跳到该工程实际使用的 Editor 或渲染管线包源码。

**计划基线**：2026-12-26。仓库起点为 `3b22a75`。下文的功能、测试和工期均为计划；版本边界来自官方资料，实机验证安排在各里程碑中。

## 功能范围与优先级

Rider 能为同一份共享 HLSL 切换调用它的 Shader 程序，并按当前上下文分析宏、符号和引用。UnityShaderAda 将用相同样例比较 Rider、已有 VS Code 扩展和本插件，记录跳转位置、补全候选及误报。[Rider 的 Unity Shader 支持](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html) · [VS Code Unity Shader 扩展](https://marketplace.visualstudio.com/items?itemName=ashiqi.UnityShader)

| 优先级 | 交付内容 | 验收场景 |
| --- | --- | --- |
| P0 首版 | ShaderLab 高亮、大纲、折叠、上下文和源码符号补全；识别 CG/HLSL 程序块及共享块；解析相对路径、Unity 内置 include 和包路径；支持入口与函数定义跳转、悬停和基础诊断 | 在 Built-in 和 URP 中走通“Pass → 入口 → 库函数”；在同一文件的两个 Pass 中声明同名入口，F12 各自定位正确；修改尚未保存时，诊断仍落在原文件对应位置；在当前 Pass 补全可见变量、参数、类型、函数、宏和已声明的 Shader 关键字 |
| P1 项目级分析 | 支持 `.compute` 和 `#pragma kernel`；切换共享 include 的 Pass 上下文；分析 `shader_feature`、`multi_compile` 和条件分支；支持 `UsePass`、`Fallback` 导航、查找引用和重命名 | 两个 Pass 用不同宏包含同一文件，切换后跳到各自的定义；重命名一个 Pass 只更新指向它的引用 |
| P2 Unity 集成 | 支持 C# 中 `Shader.Find` 的字符串导航、跨语言重构、Unity 编译诊断回传 | 从 C# 跳到 Shader 声明；在 VS Code 打开 Unity 报错对应的源文件和行。帧检查与 GPU 源码调试另行评估依赖和工期 |

### P0 源码补全验收

- 使用当前未保存文档的源码，补全当前程序及同文件共享代码块中可见的声明。函数和入口名支持前向发现；局部变量只在声明后的作用域内出现。Pass、函数和嵌套块的私有声明各自隔离。
- 在表达式中提供对象宏、函数式宏和显式声明的 Shader 关键字。在 `#if`、`#elif`、`#ifdef`、`#ifndef` 中提供宏和关键字，在 `#undef` 中提供当前可见的宏。共享块按外层到内层处理，按游标位置应用 `#define` 与 `#undef`。
- P1 负责求值条件表达式并根据选定变体过滤候选。P0 跳过仅在条件分支里声明的宏或关键字，保留同文件范围内的静态声明分析。跨文件符号补全、成员类型和重载匹配随语义分析推进。
- 在 BuiltinExample 的 `PlanarReflectionTest.shader` 上用隔离 VS Code 宿主验收变量、参数和入口补全。这个 Shader 的源码保持原样。宏、关键字、续行和取消定义用临时样例验证，测试配置中只启用 UnityShaderAda 和 VS Code 内置能力。

## 版本与管线的判定

同一个扩展服务多个 Unity 版本。Editor 版本决定支持的语法，管线及其实际包版本决定可用库和关键字，SubShader 与 Pass 决定当前代码能看到的定义。

| 版本边界 | 官方行为 | 插件行为 |
| --- | --- | --- |
| Unity 2019.4 | 同一代 Editor 既有 Built-in 工程，也支持 URP 7.x。[2019.4 URP 包文档](https://docs.unity3d.com/cn/2019.4/Manual/com.unity.render-pipelines.universal.html) | 在 Built-in 样例中解析 `UnityCG.cginc` 和 `UnityObjectToClipPos`；在 URP 样例中沿 `Core.hlsl` 的 include 链定位 `TransformObjectToHClip` |
| Unity 6.1 / URP 17.1 | `_FORWARD_PLUS` 弃用，推荐 `_CLUSTER_LIGHT_LOOP`。[URP 17.1 升级指南](https://docs.unity.cn/6000.6/Documentation/Manual/urp/upgrade-guide-unity-6-1.html) | 在匹配的包版本提示弃用和替代写法；保留 Unity 6.0 对应版本的补全和诊断行为 |
| Unity 6.7 LTS → 7.0 Beta | Built-in 在 6.7 LTS 生命周期内仍受支持，7.0 Beta 已移除。7.0 的破坏性变更包括 Surface Shader 和旧式固定功能 Shader 语法。[Beta 图形更新](https://discussions.unity.com/t/graphics-updates-with-the-unity-7-beta-preview-release-feedback-request/1743136) · [语法变更说明](https://discussions.unity.com/t/planned-breaking-changes-in-unity-7-0/1740094/1) | 6.7 Built-in 中保留 `#pragma surface` 的入口导航。7.0 迁移工程中仍解析旧文件，在不兼容的具体指令上定位问题 |
| Unity 7.0 的 HDRP、URP 与自定义 SRP | HDRP 在 7.0 弃用，官方计划支持到首个 Unity 7 LTS，并在其后移除。URP 是后续重点，自定义 SRP 仍可开发。[官方管线路线图](https://unity.com/topics/the-path-to-a-single-render-pipeline-in-unity-7) | 为现有 HDRP 工程保留补全与源码跳转，弃用信息按项目展示一次。新模板优先 URP，自定义 SRP 按工程源码分析。待后续版本发布后核实具体移除边界 |

## 实现路线

1. **识别工程。** 读取 `ProjectSettings/ProjectVersion.txt` 的完整 Editor 版本及发布阶段。结合 `Packages/manifest.json`、可用的 `packages-lock.json` 和实际安装目录解析包来源和版本。读取 Graphics 的默认管线及 Quality 的覆盖配置，按选定质量级别确定活动管线；配置不完整或存在歧义时允许用户选择上下文。[Unity 活动管线选择规则](https://docs.unity.com/en-us/engine/7000.0/manual/render-pipelines/choose-a-render-pipeline/srp-setting-render-pipeline-asset)
2. **提取内嵌程序。** 使用 TypeScript 实现 VS Code 客户端，通过语言服务器协议（LSP）调用分析服务。解析 ShaderLab 结构，为每个 Pass 的程序块合入可见的 `CGINCLUDE` 或 `HLSLINCLUDE`。保留虚拟文档与原文件的双向位置映射，补全、F12 和诊断使用同一份未保存的文档快照。[VS Code 嵌入语言指南](https://code.visualstudio.com/api/language-extensions/embedded-languages)
3. **按实际来源索引。** 解析相对 include、`Assets/`、嵌入包、本地包、包缓存及匹配 Editor 的内置 include。按 SubShader 的 `RenderPipeline` 标签、Pass 的 include 链和宏确定符号。缺少 Editor 或依赖包时，指出缺失的搜索根，抑制由此产生的连锁误报。包升级或上下文变更后，刷新受影响的索引。
4. **验证 HLSL 后端。** 首周比较候选服务在旧式 CG、Unity 宏、未保存文件和跨平台分发上的表现，并核对分发许可。若深层类型分析未通过，首版以已验证的声明、入口和定义导航交付，再单独估算类型推断。[候选 ShaderLab 语言服务器](https://github.com/shader-ls/shader-language-server)
5. **维护兼容性规则。** 每条规则记录适用的 Editor 或包版本、管线、严重度、来源和边界样例。库函数签名从本地源码读取。Beta 规则保留验证时的具体版本，正式版发布后用对应 Editor 导入结果复核。

## 测试矩阵

每个样例固定 Editor 构建号和包版本，记录源码、期望的跳转目标或诊断位置。使用对应 Editor 的导入结果核验兼容性，再在 VS Code 扩展宿主中执行编辑器操作。下表是待执行的验收用例。

| 阶段 | 工程组合 | 必须通过的检查 |
| --- | --- | --- |
| P0 | 2019.4 Built-in / 2019.4 URP 7.x | 同一 Editor 下分别解析内置与包内 include；导航到工程实际使用的源码 |
| P0 | Unity 6.0 URP / 6.1 URP 17.1 | 同一份含 `_FORWARD_PLUS` 的源码仅在对应的弃用边界触发提示 |
| P0 | 6.7 LTS Built-in / 7.0 Beta 迁移样例 | 同一份 Surface Shader 在 6.7 可导航，在 7.0 准确标出不兼容指令 |
| P0 | 7.0 Beta URP / 7.0 Beta HDRP | 两个工程各自跳到正确的包源码；HDRP 可继续编辑，项目级提示只出现一次 |
| 常规回归 | 2022.3 LTS URP | 包升级、编辑未保存文件、多 Pass 同名入口，以及缺失 include 的诊断定位 |
| 后续扩展 | 2020.3、2021.3、自定义 SRP、多管线 SubShader | 逐步补齐包版本、Pass 选择和共享 include 的宏分支覆盖 |

## 里程碑与估时

以一名全职开发者、可取得对应 Editor 测试环境、HLSL 后端可以复用为估算前提。原首版预算为 **5–7 周**；第 1 周核实新增版本矩阵的环境成本和后端能力后更新估算。

| 里程碑 | 预计投入 | 完成条件 |
| --- | --- | --- |
| M0 技术验证 | 1 周 | 在 VS Code 运行最小扩展；在 2019.4 Built-in 和 URP 样例演示跨 include 导航；确定后端，记录对标结果、可取得的 Editor 版本和修订排期 |
| M1 编辑与工程解析 | 2–3 周 | 完成结构大纲、程序块提取、工程及包版本识别、include 补全与跳转；建立固定版本回归样例 |
| M2 首个可试用 VSIX | 2–3 周 | 完成入口与函数导航、悬停、版本诊断；跑通 P0 矩阵，在 Windows 和 macOS 安装并验证核心路径，发布时列明已验证版本 |
| M3 项目级语义 | 首版后 4–6 周 | 交付 Compute、变体与共享 include 上下文、Pass 导航及限定作用域的重构 |
| M4 Unity 集成 | 完成接口验证后估时 | 验证 Editor 诊断回传和 C# 导航接口，确定支持版本及分发方式后实施 |
