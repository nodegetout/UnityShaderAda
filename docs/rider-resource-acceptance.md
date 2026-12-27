# Rider 资源对照与 B 阶段验收

对照基线为 Rider 2026.3.2 和安装版 UnityShaderAda 0.97.0（`62b1275`）。使用 Unity 6.7.1f1 临时解决方案，复用仓库里的纹理与结构化缓冲区夹具。B 本轮范围为 `Texture2D`、`Texture2DArray` 的 `Sample`、`SampleLevel`、`SampleGrad`、`Load` 及 `StructuredBuffer<T>`、`RWStructuredBuffer<T>` 的元素访问。

[纹理采样夹具](../tests/unity-hlsl-texture-sampling/README.md) · [资源与缓冲区夹具](../tests/unity-hlsl-resource/README.md)

## 补全与活动参数

补全正对照用 `LevelExact.shader:20` 的普通结构 `Varyings`。在 `output.` 处执行 **Basic Completion** 后按 Tab，Rider 插入 `position`。后续用 ASCII 点号和前缀触发候选，以接受后实际写入的内容为准。

Parameter Info 正对照在已纳入 Unity 解决方案的 `ComputeRWWriteRead.compute` 临时副本中调用 `CombineProbe(0.25, 0.75)`。将光标放在第二个实参前按 `⌘P`，Rider 显示 `(float baseValue, float gainValue) -> float` 并高亮 `float gainValue`。移到第一个实参可再次显示签名。同一窗口的 C# 调用也能显示并高亮第二个参数。未纳入解决方案的临时文件无法复现该正对照，最终以已索引文件为准。在已索引的 `LevelExact.shader` 内重复普通函数对照时未观察到弹窗。[JetBrains 的 Parameter Info 说明](https://www.jetbrains.com/help/rider/Coding_Assistance__Parameter_Info.html)

| 场景 | Rider 实测 | UnityShaderAda 0.97.0 隔离宿主回归 |
| --- | --- | --- |
| `Texture2D.Sample`、`Texture2DArray.Sample` | 两种接收器均从 `Sampl` 接受 `Sample`。实测候选顺序先为 `SampleGrad`、`SampleLevel`，下移两次后按 Tab 插入 `Sample`。在坐标实参前未观察到活动参数弹窗。 | 通过方法补全及坐标活动参数校验，分别使用 `float2` 和 `float3`。 |
| `Texture2D.Load`、`Texture2DArray.Load` | 两种接收器均键入 `Lo` 后按 Tab 插入 `Load`。ShaderLab 中 `int3`、`int4` 坐标前未观察到弹窗。`ComputeLoad.compute:7` 的偏移实参及 `ResourceControls.compute:13` 的 typed `Load` 坐标也未观察到弹窗。 | 通过方法补全、坐标与偏移活动参数校验。 |
| `Texture2D.SampleLevel`（`LevelExact.shader:25`） | Basic Completion 后接受 `SampleL` → `SampleLevel`。对照中 `1.0` 的 LOD 位置未观察到弹窗。 | 通过方法前缀补全，第三个参数为 LOD。 |
| `Texture2DArray.SampleGrad`（`ArrayGradExact.shader:25`） | Basic Completion 后接受 `SampleG` → `SampleGrad`。第二个二维梯度实参前未观察到弹窗。 | 第四个参数对应第二个二维梯度，也覆盖最后一个参数尚未输入的场景。 |
| `ArrayLevelOffset`、`ArrayGradClamp`、`ArrayLevelStatus` | 将现有夹具中的调用逐个复用于同一个已索引的 ShaderLab 文件。在偏移、clamp、status 实参前执行 Parameter Info，均未观察到弹窗。 | 隔离宿主验证偏移重载及合法 clamp、status 用例。Unity 原生回归通过。 |
| 带类型参数的纹理返回分量 | `ArrayTypedPair.shader:25` 的 `SampleLevel(...).` 和 `ResourceControls.compute:13` 的 `Load(...).` 默认候选均插入了 `__pragma()`。在前者实际键入 `x` 或 `y` 后按 Tab，编辑器插入空格，未接受到相应的分量候选。 | 两种 `float2` 返回值均验证 `x`、`y`、`r`、`g`。数组采样用例验证排除 `z`、`w`、`b`、`a`，`Load` 用例验证排除 `z`、`w`。 |
| `StructuredBuffer<ProbePayload>` | `StructuredField.shader:20` 实际键入 `ProbeBuffer[1].to` 后按 Tab 插入 `tone`。该 ShaderLab 下标未观察到参数弹窗。对应的 `ComputeStructuredField.compute:7` 在下标 `1` 前显示 `(unsigned int) const -> const ProbePayload&`。 | 通过 `tone`、`lanes` 成员补全及 `ProbePayload operator[](uint index)` 的活动参数校验。 |
| `RWStructuredBuffer<ProbePayload>`（`ComputeRWWriteRead.compute:7`） | Basic Completion 后接受 `ProbeWrite[0].to` → `ProbeWrite[0].tone`。下标 `0` 前显示 `(unsigned int) const -> ProbePayload&`。 | 通过 `tone`、`lanes` 成员补全及 `ProbePayload operator[](uint index)` 的活动参数校验。 |

Rider 在 Compute 中的两种缓冲区签名分别展示只读和可写的返回引用。0.97.0 在这两种情况下显示元素类型和索引参数。纹理签名及类型化返回补全的观测仅适用于本版 Rider 和上述夹具。

## 诊断与错误范围

行列从 1 开始。Rider 的导航落点和肉眼确认的下划线范围分别记录。

| 现有夹具 | Rider 编辑器观察 | UnityShaderAda 0.97.0 |
| --- | --- | --- |
| `BadArrayLoadWidth.shader` | 第 25 行第 24 列，红线覆盖 `ProbeArray.Load`。Problems 报调用表达式类型未知。 | 标记第 25 行第 40 列的 `int3(0, 0, 1)` 实参。 |
| `BadGradWidth.shader` | 第 25 行第 24 列，导航到接收器，状态栏报调用表达式类型未知。 | 标记第 25 行第 92 列的 `float1(0.5)` 梯度实参。 |
| `BadGradArity.shader` | `SampleGrad` 缺少第二个梯度。第 25 行第 24 列起标记 `ProbeTexture.SampleGrad`，Problems 显示 `Expression of type __resharper_unknown_type is not callable`。 | 标记完整调用，诊断参数数量不匹配。 |
| `BadLevelStatusLiteral.shader` | `SampleLevel` 将 `0u` 传给 status。Problems 的当前文件视图显示无问题。 | 标记第 25 行的 `0u`，对应需要可写的 status 实参。 |
| `BadSampleSampler.shader` | `Sample` 使用比较采样器。当前文件未观察到错误导航或可读取的诊断条目。 | 标记第 20 行第 44 列的 `ProbeComparisonSampler`。 |
| `BadArrayTypedPairSwizzle.shader` | 对 `Texture2DArray<float2>` 的采样结果取 `.z`。当前文件未观察到错误导航或可读取的诊断条目。 | 标记第 25 行的 `z` 分量。 |
| `ComputeRWUnknownField.compute` | 第 7 行第 37 列，导航到 `unknownTone`，状态栏报告无法解析该符号。 | 同一字段位置，诊断指出类型上无此成员。 |
| `StructuredVectorIndex.shader` | 已打开第 20 行，当前文件视图未观察到错误导航或可读取的诊断条目。 | 标记第 20 行第 36 列的 `int2(0, 1)` 索引，Unity 实测拒绝此用例。 |

Unity 原生回归已确认上述无效调用与索引的编译结果。0.97.0 在采样器、status 和返回分量上已有具体的错误范围，未知字段位置与 Rider 一致。本轮未发现需要修复的 UnityShaderAda 缺陷。

## 结项确认

本轮已完成当前约定范围的 Rider 对照。`GradTruncatedWidth.shader` 的合法梯度截断在 Rider 中也未观察到错误导航，对应 Unity 和 VS Code 的既有通过结果。根据上述补全、活动参数和四类错误范围的结果，B 可提交确认结项。缓冲区返回引用的展示差异已记录，本轮仅更新验收记录。

## 0.97.0 回归

- 本轮在验收分支重新运行 `npm test`，426 项通过。0.97.0 安装版 VSIX 先前在隔离 VS Code 中通过纹理采样与资源、缓冲区两组宿主回归。
- Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Metal 环境各通过两组原生夹具，共 85 例，包括 44 个采样探针和 41 个资源探针。
- 本轮实测后复核 88 个临时 Shader、Compute 和共享头文件及一份 C# 对照源码，逐字节与基准副本一致。BuiltinExample 保持只读，`PlanarReflectionTest.shader` 的 SHA-256 与 0.97.0 发布记录一致。Windows Frame Viewer 原生实测继续暂缓。

[回到 Rider 对标清单](rider-acceptance-scope.md#hlsl-资源对照)
