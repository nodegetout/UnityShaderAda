# Rider 资源对照与 B 阶段验收

对照基线为 Rider 2026.3.2 和安装版 UnityShaderAda 0.97.0（`62b1275`）。使用 Unity 6.7.1f1 临时解决方案，复用仓库里的纹理与结构化缓冲区夹具。B 本轮范围为 `Texture2D`、`Texture2DArray` 的 `Sample`、`SampleLevel`、`SampleGrad`、`Load` 及 `StructuredBuffer<T>`、`RWStructuredBuffer<T>` 的元素访问。

[纹理采样夹具](../tests/unity-hlsl-texture-sampling/README.md) · [资源与缓冲区夹具](../tests/unity-hlsl-resource/README.md)

## 补全与活动参数

先在 `LevelExact.shader:20` 用普通结构 `Varyings` 做触发对照。在 `output.` 处执行 Rider 的 **Basic Completion**，再按 Tab，观察到编辑器插入 `position`。实测前确认使用 ASCII 点号 `.`，因为系统输入法曾将点号键转换为全角 `。`。下表以接受后的源码验证具体候选。

| 场景 | Rider 实测 | UnityShaderAda 0.97.0 隔离宿主回归 |
| --- | --- | --- |
| `Texture2D.SampleLevel`（`LevelExact.shader:25`） | Basic Completion 后接受 `SampleL` → `SampleLevel`。在 `1.0` 前执行 Parameter Info，未捕获可读的活动参数。 | 通过方法前缀补全，第三个参数为 LOD。 |
| `Texture2DArray.SampleGrad`（`ArrayGradExact.shader:25`） | Basic Completion 后接受 `SampleG` → `SampleGrad`。在第二个梯度前触发 Parameter Info，未捕获可读的活动参数。 | 通过方法补全，第四个参数对应第二个二维梯度，亦覆盖最后一个参数尚未输入的场景。 |
| `Sample`、`Load` 与带类型参数的纹理返回分量 | 具体候选和活动参数尚未记录可复现的 Rider 结果。 | 通过 `Sample`、`Load` 的补全和签名。`Texture2DArray<float2>` 的返回分量有 `x`、`y`、`r`、`g`，并验证排除其余分量。 |
| `StructuredBuffer<ProbePayload>`（`StructuredField.shader:20`） | 在 `ProbeBuffer[1].to` 处未确认 `tone` 候选接受。在下标 `1` 前触发 Parameter Info，未捕获可读提示。 | 通过 `tone`、`lanes` 成员补全及 `operator[](uint index)` 的活动参数校验。 |
| `RWStructuredBuffer<ProbePayload>`（`ComputeRWWriteRead.compute:7`） | Basic Completion 后接受 `ProbeWrite[0].to` → `ProbeWrite[0].tone`。在下标 `0` 前执行 Parameter Info，未捕获可读提示。 | 通过 `tone`、`lanes` 成员补全及 `operator[](uint index)` 的活动参数校验。 |

Rider 的候选窗口可通过实际插入结果验收代表性条目。资源签名的弹窗观测仍有缺口，部分重试遇到前台焦点切换，当前证据不足以判断 Rider 是否支持这些活动参数提示。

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

## 剩余检查与结项条件

- **补全**。普通字段、两个纹理方法前缀和可写缓冲区字段已取得插入证据。严格逐项对标还需补录 `Sample`、`Load`、类型化返回分量和只读缓冲区字段的 Rider 可见结果。
- **签名提示**。还需取得 Rider 的活动参数证据，范围为 LOD、梯度、偏移、clamp、status 和缓冲区索引。VS Code 宿主已有基本参数、偏移重载和两类缓冲区索引提示的断言。
- **错误范围**。参数数量、字面量 status、采样器不匹配和无效返回分量已完成代表性对照。合法广播或截断场景已有 Unity 与 VS Code 结果，Rider 逐项对照可随剩余弹窗检查记录。

各项以同一夹具的可见结果为证据。B 的 0.97.0 现有范围已通过 VS Code 和 Unity 回归。Rider 完整对照仍为验收中，待补齐上述可见结果后结项。本轮只更新验收记录，沿用现有 API 范围。

## 0.97.0 回归

- 426 项 Node 单元测试通过。安装版 VSIX 在隔离 VS Code 中通过纹理采样与资源、缓冲区两组宿主回归。
- Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Metal 环境各通过两组原生夹具，共 85 例，包括 44 个采样探针和 41 个资源探针。
- 本轮实测后复核 88 个临时 Shader、Compute 和共享头文件，逐字节与对照副本一致。BuiltinExample 保持只读，`PlanarReflectionTest.shader` 的 SHA-256 与 0.97.0 发布记录一致。Windows Frame Viewer 原生实测继续暂缓。

[回到 Rider 对标清单](rider-acceptance-scope.md#hlsl-资源对照)
