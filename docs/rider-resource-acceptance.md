# Rider 资源对照与 B 阶段验收

对照基线为 Rider 2026.3.2 和安装版 UnityShaderAda 0.97.0（`62b1275`）。使用 Unity 6.7.1f1 临时解决方案，复用仓库里的纹理与结构化缓冲区夹具。B 本轮范围为 `Texture2D`、`Texture2DArray` 的 `Sample`、`SampleLevel`、`SampleGrad`、`Load` 及 `StructuredBuffer<T>`、`RWStructuredBuffer<T>` 的元素访问。

[纹理采样夹具](../tests/unity-hlsl-texture-sampling/README.md) · [资源与缓冲区夹具](../tests/unity-hlsl-resource/README.md)

## 已观测到的差异

行列从 1 开始。Rider 的导航落点和肉眼确认的下划线范围分别记录。

| 现有夹具 | Rider 编辑器观察 | UnityShaderAda 0.97.0 |
| --- | --- | --- |
| `BadArrayLoadWidth.shader` | 第 25 行第 24 列，红线覆盖 `ProbeArray.Load`。Problems 报调用表达式类型未知。 | 标记第 25 行第 40 列的 `int3(0, 0, 1)` 实参。 |
| `BadGradWidth.shader` | 第 25 行第 24 列，导航到接收器，状态栏报调用表达式类型未知。 | 标记第 25 行第 92 列的 `float1(0.5)` 梯度实参。 |
| `ComputeRWUnknownField.compute` | 第 7 行第 37 列，导航到 `unknownTone`，状态栏报告无法解析该符号。 | 同一字段位置，诊断指出类型上无此成员。 |
| `StructuredVectorIndex.shader` | 已打开第 20 行，当前文件视图未观察到错误导航或可读取的诊断条目。 | 标记第 20 行第 36 列的 `int2(0, 1)` 索引，Unity 实测拒绝此用例。 |

数组坐标和单分量梯度用例上，0.97.0 的实参诊断已有 Unity 编译验证。未知字段定位与 Rider 一致。本次观测尚未确定已有 API 范围内需要修复的 UnityShaderAda 缺陷。

## 剩余检查与结项条件

- **补全**。核对纹理方法前缀、带类型参数的纹理返回分量及两类缓冲区字段。已在 Rider 编辑器请求 Basic Completion 并尝试真实点号键入。资源字段和同一 Shader 中的普通结构字段对照均未取得可读候选列表，结果保留为待核验。
- **签名提示**。核对活动参数及 LOD、二维梯度、偏移、clamp 和 status 的重载，以及缓冲区索引提示。已在合法的 `ArrayGradExact.shader` 内明确执行 Rider 的 Parameter Info 动作，尚未取得可读参数弹窗。同样需验证 `LevelExact.shader` 的 LOD。
- **错误范围**。保留上述实测差异。剩余对照覆盖参数数量、字面量 status、采样器不匹配和无效返回分量，并确认合法转换用例的结果。

各项以同一夹具的可见结果为证据。对可复现的缺陷完成修复及独立分支回归后结项。B 仍为验收中。

## 0.97.0 回归

- 426 项 Node 单元测试通过。安装版 VSIX 在隔离 VS Code 中通过纹理采样与资源、缓冲区两组宿主回归。
- Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Metal 环境各通过两组原生夹具，共 85 例，包括 44 个采样探针和 41 个资源探针。
- 对照时临时键入的内容已恢复，88 个 Shader、Compute 和共享头文件逐字节与对照副本一致。BuiltinExample 的 `PlanarReflectionTest.shader` SHA-256 与 0.97.0 发布记录一致。Windows Frame Viewer 原生实测继续暂缓。

[回到 Rider 对标清单](rider-acceptance-scope.md#hlsl-资源对照)
