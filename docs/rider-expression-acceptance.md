# Rider HLSL 表达式签名、悬停与定义跳转对照

基线为 Rider 2026.3.2 和安装版 UnityShaderAda 0.97.0。使用隔离的 Unity 6.7.1f1 Built-in 项目，将相同六个调用放进 ShaderLab 的 `HLSLPROGRAM` 和 Compute 文件。复用现有 `ReturnTypes.hlsl` 的 `Scope::Build` 两个重载及 `ExpressionTypes.hlsl` 的 `Sample`。下文行列从 1 开始。 [重载与返回值夹具](../tests/unity-hlsl-overload-return/README.md) · [表达式成员与索引夹具](../tests/unity-hlsl-expression-members/README.md)

## 输入与实测结果

调用前定义 `float2 v = float2(3, 4)`、`float2 values[2]` 和 `Sample samples[2]`，并将 `values[1]` 和 `samples[1].lanes` 设为 `float2(5, 6)`。每个实参传给 `Scope::Build`，再读取相应返回字段。Unity 6.7.1f1 在 Metal 下运行 Compute 并渲染 ShaderLab，六个结果的和在缓冲区和红色通道均读回 `143`。ShaderLab 原生读回使用 `vert_img` 全屏 Pass，调用与返回字段表达式与编辑器夹具相同。

| `Scope::Build` 实参 | Unity 实测对应的重载及返回字段 | Rider Compute 的 Go to Declaration | UnityShaderAda 0.97.0 隔离宿主 |
| --- | --- | --- | --- |
| `v` | `float2`，`vectorTone.y` | `ReturnTypes.hlsl:14:19` | 活动签名为 `float2` 重载；调用和字段均有悬停及定义目标。 |
| `v + float3(1, 2, 3)` | `float2`，`vectorTone.y` | `ReturnTypes.hlsl:14:19` | 活动签名为 `float` 重载；调用和返回字段的悬停及定义结果为空。 |
| `false ? v : 7.0` | `float2`，`vectorTone.y` | `ReturnTypes.hlsl:14:19` | 活动签名为 `float` 重载；调用和返回字段的悬停及定义结果为空。 |
| `v[1]` | `float`，`scalarTone` | `ReturnTypes.hlsl:9:19` | 签名显示 `float` 重载；调用和返回字段的悬停及定义结果为空。 |
| `values[1]` | `float2`，`vectorTone.y` | `ReturnTypes.hlsl:14:19` | 活动签名为 `float` 重载；调用和返回字段的悬停及定义结果为空。 |
| `samples[1].lanes` | `float2`，`vectorTone.y` | `ReturnTypes.hlsl:14:19` | 活动签名为 `float` 重载；调用和返回字段的悬停及定义结果为空。实参内的 `lanes` 仍可悬停并跳转到 `ExpressionTypes.hlsl:3:24`。 |

- **签名提示。** Rider 在 Compute 的六个调用里均显示两个签名，实机确认普通 `v` 与向量加法的 `float2` 重载行高亮。ShaderLab 中复测普通 `v`、加法、三元及结构数组索引时，`⌘P` 未显示参数弹窗。0.97.0 的 ShaderLab 与 Compute 结果相同，在实参起点和结束处均返回两个签名且活动参数为第一个。
- **F12。** Rider 的 `⌘B` 还从算术调用的返回字段跳到 `ReturnTypes.hlsl:5:31`，这在 ShaderLab 和 Compute 都通过。Compute 的 `scalarTone` 跳到 `ReturnTypes.hlsl:4:30`。ShaderLab 的 `samples[1].lanes` 跳到 `ExpressionTypes.hlsl:3:24`。0.97.0 的普通 `v` 对照同样准确跳到向量重载及 `vectorTone`。
- **悬停。** Rider 的本机键位表将 Quick Documentation 绑定到 `F1` 和 `⌃J`。在 HLSL 位置和有 XML 文档的 C# 对照位置均未取得可读弹窗，鼠标定位也未通过本次 Computer Use 窗口验证。Rider 的悬停显示待复核。VS Code 使用 Hover Provider 实测，普通实参可返回重载和字段声明，五个复合实参的调用与返回字段均无内容。 [Rider 快速文档](https://www.jetbrains.com/help/rider/Coding_Assistance__Quick_Documentation.html)

## 后续验收条件

在 ShaderLab 与 Compute 中，对同一调用核对签名选中的重载、悬停显示的类型和 F12 的声明位置。三者应与 Unity 实测一致。至少覆盖向量算术截断、标量广播三元、向量分量索引、数组元素和结构数组字段；验证直接访问 `lanes` 和普通变量实参的行为。补齐 Rider 悬停的可见证据，保留 ShaderLab 与 Compute 的实测差别。

本轮只做对照和记录。临时夹具恢复后逐字节比对通过，BuiltinExample 保持只读，Windows Frame Viewer 继续暂缓。

## 0.98.0 修复验收

在 ShaderLab 和 Compute 中复用上表五个复合实参与普通变量对照。0.98.0 在实参起点和终点均选择正确的活动签名。调用和返回字段的悬停与 F12 对应实际重载和声明，实参内的 `lanes` 也保持可导航。标量与向量重载分别从复合调用发起查找引用和重命名，检查涉及的 ShaderLab、Compute 和共享 HLSL 中的完整位置与替换文本。重命名以 `WorkspaceEdit` 验证，夹具源码保持原样。

Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 在临时 Built-in 项目的 Metal 回归中，Compute 缓冲区和 ShaderLab 红色通道均读回 `143`。条件字段、宏和越界实参在单测中保持未判定。Rider 的悬停证据沿用上方记录。 [夹具和复现方式](../tests/unity-hlsl-compound-overloads/README.md)

## 0.99.0 嵌套调用验收

ShaderLab 与 Compute 使用同一份 HLSL 声明验证标量、向量和结构体返回值，包含多层调用和结构体字段。隔离 VS Code 核对内外层活动签名、悬停和 F12，并检查各重载在两类文件及共享头文件中的精确引用和重命名编辑。0.98.0 的普通与复合实参用例通过回归。

| 场景 | 0.99.0 VS Code 验收 | Unity Metal 实测 |
| --- | --- | --- |
| 内层与外层均确定 | 内外层绑定目标及返回字段正确。外层闭括号尚未输入时也可使用已经闭合的内层返回类型。 | ShaderLab 像素为 RGBA `(13, 30, 64, 255)`，Compute 缓冲区为 `(13, 30, 64)`。 |
| 内层 `Cross` 歧义 | 只在内层函数名报告重载歧义。外层 `Select` 不提供猜测的绑定或活动签名，引用和重命名保持保守。 | 两类文件均报 `Nested::Cross` 歧义。 |
| 内层 `Make` 已绑定，外层 `Choose` 歧义 | 内层仍可导航，外层函数名报告歧义。 | 两类文件均报 `Nested::Choose` 歧义。 |

原生结果在 Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的临时 Built-in 项目中一致。两种歧义均定位到 ShaderLab 第 17 行、Compute 第 9 行。 [夹具与复现方式](../tests/unity-hlsl-nested-overloads/README.md)
