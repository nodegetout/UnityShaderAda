# UnityShaderAda 0.77.0 对标 Omni Shader Tools for Unity Pro

基线为 VS Code 版 UnityShaderAda `release/v0.77.0`（`7ec0177`）。以用户提供的 14 项 Pro 功能表为检查范围，用 Omni 的公开变更日志补充各项行为，再核对本仓库实现和验收记录。**14 项都有对应能力，4 项核心工作流已覆盖，10 项存在已知差距或仍需专项对照。整体尚未达到 Pro 同等覆盖。** 本次使用已发布的 UnityShaderAda 安装包做了代表性宿主回归。Omni Pro 的同夹具运行结果仍待采集。

0.77.0 本次复核通过 340 项 Node 测试，安装包的源码文档、变体灰显、静态语法诊断和符号导航四项隔离宿主回归均通过。BuiltinExample 目标 Shader 的校验值一致。

[Omni VS Code 版功能表](https://marketplace.visualstudio.com/items?itemName=amlovey.amlovey-omnishader-vsc) · [Omni VS Code 版变更日志](https://github.com/OmniShader/ISSUES/blob/main/CHANGELOG_VSCODE_UNITY.md) · [UnityShaderAda 既有验收记录](shader-parity.md)

## 逐项对照

| Pro 功能 | 0.77.0 判定 | 当前证据与差距 |
| --- | --- | --- |
| 语法高亮 | 核心覆盖 | VS Code 自带 ShaderLab 与 HLSL TextMate 语法覆盖 `.shader`、`.hlsl`、`.hlsli`、`.cginc`、`.compute`。UnityShaderAda 补充内置函数、语义、Unity 全局变量和宏的语义高亮。`.hlslinc` 映射到 HLSL。见 [0.21.0 语义高亮](shader-parity.md#0210-验收进展)。 |
| 基础代码补全 | 核心覆盖 | ShaderLab 结构和状态、HLSL 类型及内置候选、Unity pragma、语义和 include 路径已有补全。参见 [补全模型](../test/program-completion.test.cjs)与 [pragma 实测](../tests/unity-compiler-pragma-completion/README.md)。 |
| 悬停信息 | 部分覆盖 | 有 ShaderLab 指令和 Render State 说明、HLSL 内置函数、Unity 宏及库参考、函数和结构体字段源码信息。Omni 已公开支持普通宏的文档注释与 ShaderLab 属性源码文档。对应的源码注释绑定和悬停仍需补齐。见 [源码文档验收](shader-parity.md#0330-验收进展)及 [Omni 1.0.8 至 1.1.0](https://github.com/OmniShader/ISSUES/blob/main/CHANGELOG_VSCODE_UNITY.md#110)。 |
| 代码片段 | 核心覆盖 | 已贡献 ShaderLab 属性、HLSL Pass、材质 CBUFFER、Compute Kernel 四个片段，并提供 Unity Shader 新文件模板。已验证片段插入及代表性模板的 Unity 编译。见 [片段定义](../snippets/shaderlab.json)、[HLSL 片段](../snippets/hlsl.json)及 [0.7.0 验收](shader-parity.md#070-验收进展)。 |
| 文档符号 | 核心覆盖 | 大纲包括 Shader、SubShader、Pass、属性、嵌入程序、结构体及字段、函数和 Compute Kernel。工作区符号搜索覆盖工程和已解析包。见 [分层大纲及工作区搜索](../tests/unity-shader-symbol-navigation/README.md)。 |
| 文档注释 | 部分覆盖 | 能读取现有 Doxygen 函数注释并显示说明、参数和返回值。`///` 自动生成 XML、`//*` 自动生成 Javadoc 风格注释、XML 标签解析及 ShaderLab 属性注释仍缺。见 [注释解析](../src/hlslDocumentation.ts)及 [Omni 注释工作流](https://github.com/OmniShader/ISSUES/blob/main/CHANGELOG_VSCODE_UNITY.md#109)。 |
| 签名帮助 | 部分覆盖 | 支持跨 include 函数、内置函数、多个重载、嵌套调用当前参数和参数文档。当前签名优先按实参位置和参数数量选择。同参数数量的重载、命名空间及默认参数需以同一夹具对照。见 [签名帮助实现](../src/server.ts#L1908)及 [签名测试](../test/hlsl-signatures.test.cjs)。 |
| 完整代码补全 | 部分覆盖 | 已有源码符号、宏与关键字、活动分支、共享 Pass 和 Kernel 上下文、结构体字段及部分嵌套成员、Unity API 和包路径补全。命名空间、枚举成员、通用表达式类型推导和声明级跨文件作用域仍是重点差距。见 [成员验收](shader-parity.md#0350-验收进展)、[宏 include 验收](shader-parity.md#0730-验收进展)及 [Omni 命名空间和枚举](https://github.com/OmniShader/ISSUES/blob/main/CHANGELOG_VSCODE_UNITY.md#100)。 |
| 代码格式化 | 部分覆盖 | 已有全文和选区格式化、制表符/空格、缩进、Allman、Tags、CBUFFER 和 include guard。当前主要处理行首缩进和部分布局。需对照测试表达式空格、单行控制流、命名空间和枚举、括号风格往返及 `.editorconfig`。见 [格式化实现](../src/shaderFormat.ts)及 [Omni 格式化历史](https://github.com/OmniShader/ISSUES/blob/main/CHANGELOG_VSCODE_UNITY.md#0021b)。 |
| 转到定义 | 部分覆盖 | 已有函数、入口、局部变量、已解析结构体字段、字面及宏 include、UsePass、Fallback、Compute Kernel 和 C# 字符串形式 Shader.Find 的 F12。HLSL 全局变量、类型、宏及复杂重载的统一定位仍缺完整证据。见 [F12 实现](../src/server.ts#L752)及 [Shader.Find 0.77.0 验收](shader-parity.md#0770-验收进展)。 |
| 查找引用 | 部分覆盖 | 已有局部变量、可绑定函数和字段的引用索引，以及 Shader、Pass、UsePass、Fallback 和 C# 字面调用。宏、全局变量和类型，以及宏、未知分支或各 Pass 造成的歧义绑定仍需扩展。见 [跨文件函数验收](shader-parity.md#0140-验收进展)与 [字段引用验收](shader-parity.md#0360-验收进展)。 |
| 错误诊断 | 部分覆盖 | 编辑器已报告缺失 include/入口、结构配对、部分参数、构造器、swizzle、输出参数和未使用声明。Unity 编译诊断可另行回传。Omni 公开覆盖未解析符号及赋值、二元表达式和条件块等类型错误。UnityShaderAda 仍缺统一的名称解析和通用类型检查。见 [变体语法诊断](../tests/unity-variant-syntax-diagnostics/README.md)及 [Omni 诊断范围](https://github.com/OmniShader/ISSUES/blob/main/CHANGELOG_VSCODE_UNITY.md#0015b)。 |
| 重命名 | 部分覆盖 | 已验证 HLSL 局部符号、部分跨文件函数和字段，以及 Shader/Pass 名称与 C# 字面调用。遇到歧义会拒绝编辑。宏、全局变量、用户类型、复杂重载和部分预处理分支仍存在覆盖缺口。C# 常量与符号绑定在独立分支开发中。见 [字段重命名实测](shader-parity.md#0360-验收进展)及 [跨语言重命名实测](../tests/unity-csharp-concat-shader-find/README.md)。 |
| Live Testing | 部分覆盖 | 已有关键词、图形 API、着色阶段、Pass 和 Compute Kernel 驱动的分支灰显、导航与补全。Omni 还可从 `//!` 注释读取临时宏名和值。0.77.0 缺少等效的任意宏临时输入。可选 Unity Editor 桥支持真实编译及材质、网格、场景预览。见 [分支预览测试](../tests/variant-branch-lens-host/run.cjs)、[Unity 编译联测](../tests/unity-live-bridge/README.md)及 [Omni Live Testing 定义](https://github.com/OmniShader/ISSUES/blob/main/CHANGELOG_VSCODE_UNITY.md#112)。 |

## 0.78.0 至 0.89.0 更新

| Pro 功能 | 新增验收 | 仍待完成 |
| --- | --- | --- |
| 完整代码补全、F12、引用、重命名 | 全局变量、结构体、`typedef`、普通宏与可解析的宏替换列表使用同一绑定，覆盖 include、Pass 和 Compute Kernel。0.81.0 增加命名空间限定变量和类型，0.85.0 覆盖限定函数重载。 | 命名空间名称本身的重构、枚举、表达式类型推导及由拼接生成的标记。 |
| 错误诊断 | 同一符号绑定识别可判定的未声明操作数。0.83.0 增加向量赋值、部分矩阵加法和 `if`、`while` 条件的类型诊断，VS Code 与三版 Unity 使用同源夹具。 | 其他隐式转换、通用运算符及重载类型检查。 |
| 文档注释、悬停、签名帮助 | VS Code 宿主验证 XML 和 Doxygen 生成、函数悬停和签名、ShaderLab 属性和源码宏。0.84.0 增加精确类型和默认尾参选择，0.85.0 增加限定函数和已校验的隐式转换排序，0.86.0 支持未完成的限定调用。 | 复杂隐式转换、可写实参与输出参数，以及无法确定实参类型的对照。 |
| Live Testing | `//!` 临时宏赋值覆盖独立头文件、Shader Pass 和 Compute Kernel。灰显、补全与 F12 随未保存的宏值和所选上下文更新，三版 Unity 验证原始与等效宏输入的编译分支。 | Omni Pro 同一夹具的对照结果尚待采集。 |

[0.78.0](shader-parity.md#0780-验收进展) · [0.79.0](shader-parity.md#0790-验收进展) · [0.80.0](shader-parity.md#0800-验收进展) · [0.81.0](shader-parity.md#0810-验收进展) · [0.82.0](shader-parity.md#0820-验收进展) · [0.83.0](shader-parity.md#0830-验收进展) · [0.84.0](shader-parity.md#0840-验收进展) · [0.85.0](shader-parity.md#0850-验收进展) · [0.86.0](shader-parity.md#0860-验收进展)

0.87.0 增加精确类型的可写 `out` 和 `inout` 重载。0.88.0 按三版 Unity 的实测顺序处理相对和绝对限定函数。0.89.0 验证当前 Pass 或 Kernel 的计算式 include 与限定函数签名和跳转。0.90.0 扩展复杂类型别名和同形状数值回写，签名、F12、引用和重命名沿用同一绑定。 [0.87.0](shader-parity.md#0870-验收进展) · [0.88.0](shader-parity.md#0880-验收进展) · [0.89.0](shader-parity.md#0890-验收进展) · [0.90.0](shader-parity.md#0900-验收进展)

0.91.0 验收跨 include 的别名成员链、函数返回值成员和向量分量补全，以及未知成员、无效分量和向量赋值的错误定位。通用表达式与重载错误定位仍待逐项验证。 [0.91.0](shader-parity.md#0910-验收进展)

0.92.0 验收重载确定后的结构体和向量成员补全，以及无匹配和歧义调用的精确错误范围。 [0.92.0](shader-parity.md#0920-验收进展)

0.93.0 验收保存后的 Unity 实时编译与 Problems 回传，保留手动编译命令。实测覆盖已保存 ShaderLab Pass、已选变体和连续保存。 [0.93.0](shader-parity.md#0930-验收进展)

0.94.0 验收算术、三元和索引表达式的成员补全，以及形状不匹配、无效分量和非法索引的精确诊断。 [0.94.0](shader-parity.md#0940-验收进展)

0.95.0 验收选定 Compute Kernel 的保存后自动编译、真实 Unity 错误回传和 include 文件位置。 [0.95.0](shader-parity.md#0950-验收进展)

## 后续验收顺序

1. **补全与诊断。** 优先验证类型成员、表达式类型和错误定位，使用同源夹具核对编辑器与 Unity 编译结果。
2. **Live Testing。** 同时验收编辑器内变体跟踪与 Unity 实时编译回传。
3. **其余功能。** 按用户提供的 14 项功能表逐项确认行为，使用同源夹具验收。 [已确认的验收范围](omni-pro-acceptance-scope.md)

C# `Shader.Find` 常量解析与符号绑定继续在原独立分支处理。Windows RenderDoc 留在总对标矩阵，本轮 Omni Pro 的 Shader 编程验收优先推进。
