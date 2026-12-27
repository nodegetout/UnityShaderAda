# Omni Pro 14 项功能历史验收清单

当前项目验收入口已切换至 [Rider Unity Shader Development 与 Frame Viewer 验收清单](rider-acceptance-scope.md)。以下保留截至 0.97.0 的 Omni Pro 对照。

本清单以 UnityShaderAda `release/v0.95.0`（`e5c54da`）为基线，并记录截至 0.97.0 的资源编辑进展。范围以用户提供的 Omni Pro 功能表和后续确认的验收行为为准。**5 项通过当前核心验收，9 项部分通过。** 「部分通过」的功能已有可复现的工作流，同时存在已复现的差距或待验收场景。Omni Pro 同夹具对照仍待完成。

## 测试基线

- 0.95.0 全量单测复跑通过，共 418 项。用已安装的 0.95.0 VSIX 在隔离 VS Code 中复跑了片段、编译 pragma 补全、文档注释与悬停、符号大纲、格式化和别名重载绑定六组测试。
- 表达式成员补全与精确诊断使用 35 个 Unity 同源探针。Unity 2022.3.62f3、6.7.1f1、7.0.0b2 的 Metal 实测一致。编辑器的字符范围用隔离宿主核对，Unity 编译回传按原生文件和行定位。 [表达式夹具](../tests/unity-hlsl-expression-members/README.md)
- Shader Pass 保存编译与 Compute Kernel 保存编译已通过隔离联测，Compute 的自动回传在 Unity 6.7.1f1、7.0.0b2 验证。Unity 2022.3 的证据覆盖 Compute 原生 API 探针。自动回传使用随 VSIX 提供的 Live Testing 0.7.0 桥。 [联测记录](shader-parity.md#0950-验收进展) · [复现步骤](../tests/unity-live-bridge/README.md)
- 0.96.0 在三版 Unity Metal Editor 验证 41 个资源探针，并在隔离 VS Code 验证补全、签名与诊断。 [资源夹具](../tests/unity-hlsl-resource/README.md)
- 0.97.0 在同三版 Editor 验证 44 个纹理采样探针，并在隔离 VS Code 核对类型、方法、签名与诊断范围。 [纹理采样夹具](../tests/unity-hlsl-texture-sampling/README.md)
- BuiltinExample 保持只读。Windows RenderDoc 继续暂缓。

## 逐项验收

| Omni Pro 功能 | 0.97.0 结论 | 已通过的行为和证据 | 剩余差距 |
| --- | --- | --- | --- |
| 语法高亮 | 通过 | ShaderLab 和 HLSL 的词法高亮沿用 VS Code 语言支持。隔离宿主验证了 Shader Pass 和 Compute 中的内置函数、语义、Unity 全局量及宏语义高亮，以及同名遮蔽、注释、字符串和 UTF-16 范围。 [语义高亮验收](shader-parity.md#0210-验收进展) | 独立头文件的各扩展名和主题组合可补兼容性抽测。 |
| 基础代码补全 | 通过 | 已覆盖 ShaderLab 属性、渲染状态、入口、include 路径、内置类型和函数。0.95.0 复跑了按 Pass 区分的 pragma、目标特性、渲染器和续行补全。 [基础验收记录](../README.md#020-p0-验收) · [编译 pragma 夹具](../tests/unity-compiler-pragma-completion/README.md) | 项目类型、资源和表达式成员见「完整代码补全」。 |
| 悬停信息 | 部分通过 | Unity 内置和 ShaderLab 指令说明，以及源码函数、属性、宏的 XML／Doxygen 文档可显示。0.95.0 复跑了源码文档悬停。 [源码文档验收](shader-parity.md#0800-验收进展) | 已复现 `(items[0]).lanes` 能补全字段，悬停取不到声明。资源成员类型和多候选悬停也待验证。 |
| 代码片段 | 通过 | 0.95.0 复跑 ShaderLab 片段与新建 ShaderLab／Compute 文档。现有片段涵盖属性、Pass、CBUFFER 和 Kernel，代表性模板已有 Unity 编译或 GPU 读回记录。 [模板与片段验收](shader-parity.md#070-验收进展) | 现有四类片段满足当前验收范围。 |
| 文档符号 | 部分通过 | 0.95.0 复跑了 Shader、SubShader、Pass、程序、属性、函数、结构体字段和 Kernel 的大纲，以及未保存编辑和同名声明的工作区符号搜索。 [同源夹具](../tests/unity-shader-symbol-navigation/README.md) | 已复现命名空间中的函数平铺在大纲中。需补命名空间节点、`typedef` 条目及层级下的跳转。 |
| 文档注释 | 通过 | 0.95.0 复跑了 `///` XML、`//*` Doxygen 生成、参数与返回值、ShaderLab 属性、普通宏、结构体字段，以及跨 include 的悬停和签名。 [宿主与 Unity 夹具](../tests/unity-hlsl-doc-generation/README.md) | 其他声明的注释模板或更多标签按具体场景确认。 |
| 签名帮助 | 部分通过 | 已验证未完成调用、嵌套参数、默认尾参、限定重载、别名和同形状数值回写。0.95.0 复跑了别名重载与写回选中项。已验证四种纹理方法的可选参数、纹理数组的坐标形状和结构化缓冲区的索引提示。 [签名验收](shader-parity.md#0840-验收进展) · [别名回写验收](shader-parity.md#0900-验收进展) | 已复现把三元表达式作为实参时仍显示两个候选，活动签名初始选中第一个 `float4` 重载。需要把已验证的算术、三元、索引和返回值类型用于实参排序。 |
| 完整代码补全 | 部分通过 | 按作用域、include 顺序及当前 Pass／Kernel 补全源码符号、宏、限定类型、别名成员和重载返回值。0.95.0 已回归算术、三元、索引及结构体数组的结果成员补全。已验证两种结构化缓冲区的元素成员，以及 Texture2D 和 Texture2DArray 的采样及 Load 返回分量。 [限定符号](shader-parity.md#0810-验收进展) · [表达式成员](shader-parity.md#0940-验收进展) | 剩余纹理方法、其他资源类型和 Sampler 相关编辑行为仍待验收。表达式成员与其他语义入口的行为仍有差距。 |
| 代码格式化 | 部分通过 | 全文和选区、缩进、Allman 左括号、Tags、CBUFFER、预处理和 include guard 已通过代表性用例。0.95.0 复跑了四种头文件扩展名、精确选区和重复格式化。 [Allman 联测](shader-parity.md#0320-验收进展) · [include guard 联测](../tests/unity-include-guard-format/README.md) | 待确认表达式空格、单行控制流和括号往返的目标规则，以及 VS Code 传入的格式设置与 `.editorconfig` 的工作区联动。 |
| 转到定义 | 部分通过 | 已验证入口、include、宏、HLSL 全局量和类型、限定重载及选定变体的 F12。0.95.0 复跑别名与回写重载定位。 [变体限定函数](shader-parity.md#0890-验收进展) · [别名重载](shader-parity.md#0900-验收进展) | 已复现 `(items[0]).lanes` 和三元实参决定的限定调用没有跳转结果。需让已确定的表达式成员与实参类型进入 F12。 |
| 查找引用 | 部分通过 | 已验证跨文件函数、字段、全局变量、类型、宏和限定重载的引用，覆盖同名符号、作用域遮蔽和明确的宏转发。 [共享符号绑定](shader-parity.md#0780-验收进展) · [宏转发](shader-parity.md#0790-验收进展) · [限定重载](shader-parity.md#0850-验收进展) | 复合表达式成员、由表达式类型区分的重载、不同拥有者上下文仍需补充同源引用对照。宏拼接继续保留保护。 |
| 错误诊断 | 部分通过 | 已验证缺失 include／入口、部分未声明符号和类型错误。无匹配、歧义、无效分量、矩阵形状、三元条件及非法索引已有精确范围。Unity 原生诊断可定位到 Shader、Compute 和 include 的物理行。 [重载错误](shader-parity.md#0920-验收进展) · [表达式错误](shader-parity.md#0940-验收进展) · [编译回传](shader-parity.md#0950-验收进展) | 已核对四种纹理方法的参数、缓冲区索引及字段诊断范围，包括纹理数组坐标和梯度的宽度错误。其他资源方法、嵌套表达式实参和更多隐式转换仍待验收。静态诊断继续对未知宏、平台或类型保留判断。 |
| 重命名 | 部分通过 | 已验证局部量、字段、限定重载、跨 include 全局量、结构体和可证明的宏绑定。0.95.0 复跑同一重载的精确引用与改名。既有 Unity 原生夹具重编译了 VS Code 实际保存的改名文件。 [全局符号绑定](shader-parity.md#0780-验收进展) · [重载改名复编译](shader-parity.md#0900-验收进展) | 待验证复合表达式字段、表达式实参决定的重载，以及命名空间名称本身的改名。歧义与跨变体绑定冲突继续阻止改名。 |
| Live Testing | 通过 | 已确认的变体预览与 Unity 编译回传均有实测。预览跟随 Pass、Kernel、关键词及 `//!` 临时宏。Shader Pass 保留手动并支持保存触发，Compute 保存触发支持单 Kernel 或显式选定 Kernel。真实错误回传、修正后清除、连续保存和兄弟 Kernel 隔离在宿主验证。 [临时宏预览](shader-parity.md#0820-验收进展) · [Shader Pass 回传](shader-parity.md#0930-验收进展) · [Compute 回传](shader-parity.md#0950-验收进展) | 当前自动触发入口是保存 `.shader` 或 `.compute`。共享头文件保存触发、手动 Compute 编译和其他图形后端可另行确认。 `//!` 值用于编辑器预览，真实编译使用保存源码和已选 Unity 编译上下文。 |

枚举先按 Unity 可编译性判断。既有夹具中的普通 `enum`、`enum class` 和 `enum struct` 在这三版 Unity Metal 上均被拒绝。若后续有目标 Unity 版本和图形后端可编译的样例，可以用它来定义补全及诊断验收。 [命名类型原生探针](../tests/unity-hlsl-named-types/README.md)

## 0.95.0 缺口复现

用已安装的 0.95.0 语言服务器打开以下独立 HLSL。 `(items[0]).lanes` 能补全 `lanes`，F12 和悬停均无定义结果。 `Tone::Pick` 的签名帮助列出两项，初始显示 `float4 Pick(float4 wide)`，F12 没有选中定义。大纲列出两个顶层 `Pick`，没有 `Tone` 节点。

```hlsl
struct Payload { float2 lanes; };
namespace Tone {
    float4 Pick(float4 wide) { return wide; }
    float2 Pick(float2 narrow) { return narrow; }
}
float4 Probe(bool choose, float2 value) {
    Payload items[2];
    float2 field = (items[0]).lanes;
    float2 picked = Tone::Pick(choose ? value : 1.0f);
    return float4(field + picked, 0, 1);
}
```

## 下一轮优先级

用户确认优先推进 **B · 资源类型补全与诊断**。0.96.0 验收了基础纹理调用与结构化缓冲区访问。0.97.0 验收 `Texture2D.SampleLevel`、`SampleGrad` 和 `Texture2DArray` 的四种采样与加载方式。 [0.97.0 验收记录](shader-parity.md#0970-验收进展)

| 选项 | 本轮范围 | 验收完成条件 |
| --- | --- | --- |
| B · 资源类型补全与诊断 | 继续验收其他资源类型和方法。 | 同源夹具核对新增方法候选、参数提示、返回成员和可证明的错误范围。 |
| A · 表达式语义串联 | 将已验证的算术、三元、索引和返回值类型接入重载签名提示、悬停和 F12。对绑定清楚的字段与重载复核引用和重命名。 | 同一夹具中三元实参选中 `float2` 重载并跳到定义，索引结果字段能悬停和 F12。引用与改名只改动实际绑定的选定符号，跨变体歧义保留保护。 |
| C · 命名空间与类型大纲 | 补命名空间节点、`typedef` 条目，以及嵌套和同名声明的定位。 | Shader 程序、独立 HLSL 和共享头文件的大纲对照验证层级、物理位置和未保存更新。 |
| D · 格式化规则 | 先确认表达式间距、括号和 `.editorconfig` 联动的预期，再补齐全文与选区。 | 宏续行与字符串保留，选区之外无改动，重复执行结果一致，Unity 复编译通过。 |
| E · Live Testing 扩展 | 选择共享 include 保存后编译已选拥有者，或增设手动 Compute Kernel 编译。 | 准确选择拥有者、Pass 或 Kernel，回传正确文件与行，同时验证连续保存与旧结果清理。 |
