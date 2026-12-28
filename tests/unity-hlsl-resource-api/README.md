# HLSL 资源 API 验收

补全、活动参数和诊断共用同一套资源定义。分析以当前 HLSL 程序能解析的接收器类型为准，支持模板元素类型、类型别名和可解析的包含文件。对可以确认的无效调用，分别标记方法名、整个调用、具体实参或下标。返回值的成员和分量继续使用普通的结构体成员与 swizzle 逻辑。

| 资源 | 方法 | 下标 |
| --- | --- | --- |
| `Texture1D`、`Texture1DArray` | `Sample`、`SampleLevel`、`SampleGrad`、`SampleBias`、`SampleCmp`、`SampleCmpLevelZero`、`Load`、`GetDimensions`。偏移和梯度为标量。 | 分别为一维整数坐标和带数组切片的二维整数坐标 |
| `Texture2DMS`、`Texture2DMSArray` | `Load`、`GetSamplePosition`、`GetDimensions`。声明可指定固定样本数，`Load` 接收采样索引和二维偏移，尺寸查询返回样本数。 | 分别为二维和三维整数坐标。直接下标读取样本 0，`.sample[sampleIndex][location]` 读取指定样本。 |
| `Texture2D`、`Texture2DArray` | `Sample`、`SampleLevel`、`SampleGrad`、`SampleBias`、`SampleCmp`、`SampleCmpLevelZero`、Gather 系列、`Load`、`GetDimensions` | 分别为二维和三维整数坐标，包含数组切片时放在最后一维 |
| `TextureCube`、`TextureCubeArray` | 采样方法、`SampleCmp`、`SampleCmpLevelZero`、Gather 系列、`GetDimensions`。方向坐标可带数组切片，梯度始终是三维。 | 无 |
| `Texture3D` | `Sample`、`SampleLevel`、`SampleGrad`、`SampleBias`、`Load`、`GetDimensions` | 三维整数坐标 |
| `RWTexture1D`、`RWTexture1DArray`、`RWTexture2D`、`RWTexture2DArray`、`RWTexture3D` | `Load`、`GetDimensions` | 分别为一维、二维、二维、三维和三维的可读写坐标 |
| `Buffer<T>`、`RWBuffer<T>` | `Load`、`GetDimensions` | 标量，返回 `T` |
| `StructuredBuffer<T>`、`RWStructuredBuffer<T>` | `Load`、`GetDimensions`。可写类型另外支持 `IncrementCounter`、`DecrementCounter`。 | 标量，签名分别显示 `const T&` 和 `T&` |
| `ByteAddressBuffer`、`RWByteAddressBuffer` | `Load` 至 `Load4`、`GetDimensions`。还支持 DXC 的 `Load<T>`。可写类型另支持 `Store` 至 `Store4`、`Store<T>`、按值推断的泛型 `Store` 和 SM5 的 `Interlocked*` 方法。 | 无 |
| `AppendStructuredBuffer<T>`、`ConsumeStructuredBuffer<T>` | 分别为 `Append(T)` 和 `Consume()`，两者均支持 `GetDimensions`。 | 无 |

普通纹理采样和 typed `Load` 返回声明的元素类型，`SampleCmp` 返回 `float`，`Gather` 从红通道取四个样本，`GatherRed`、`GatherGreen`、`GatherBlue`、`GatherAlpha` 可指定通道，输出保留纹理元素的标量类型。比较 Gather 接收比较采样器并返回 `float4`。二维和二维数组纹理的通道专用 Gather 支持一个偏移或四个独立偏移，Cube 和 Cube 数组纹理可接收 status。纹理方法根据资源类型展示有效的 offset、clamp 和 status 参数。`GetDimensions` 的基本纹理签名用 `out uint` 或 `out float` 接收尺寸，对于采样纹理另有指定 mip 并接收 mip 数量的签名。Unity 编译器接受在方法中转换数值类型和截断较宽的输入向量。纹理下标要求与资源匹配的坐标宽度，纹理和缓冲区的下标仍可按 HLSL 规则转换数值类型。[Microsoft 的纹理对象与方法说明](https://learn.microsoft.com/en-us/windows/win32/direct3dhlsl/dx-graphics-hlsl-to-type) · [Gather](https://learn.microsoft.com/en-us/windows/win32/direct3dhlsl/dx-graphics-hlsl-to-gather)

采样阶段、常量偏移、坐标边界、raw buffer 的二进制布局与对齐及平台后端限制由目标编译器检查。Unity 2022.3.62f3、6000.7.1f1 和 7000.0.0b2 的默认 Metal 编译路径均接受夹具中的一维采样、MSAA 和通道 Gather 正例，并因 Metal 的比较 Gather 限制拒绝 `GatherCmpGreen`。默认路径拒绝泛型 raw buffer 方法。三个 Unity 版本在 `#pragma use_dxc` 下均通过了向量、结构体与数组的泛型加载和存储用例，并由 Metal 后端拒绝泛型 `Load<T>(address, status)`。Unity 6000.7.1f1 随附的 DXC 1.10 以 `cs_6_2` 直接编译了五个 raw buffer 探针，包含 Metal 拒绝的泛型 status 重载，也以 `ps_6_2` 直接编译了 `GatherCmpGreen`。[Microsoft HLSL 资源规范](https://microsoft.github.io/hlsl-specs/specs/9-Resources.html) · [DXC 的泛型 raw buffer 方法](https://github.com/microsoft/DirectXShaderCompiler/wiki/ByteAddressBuffer-Load-Store-Additions)

Unity 6.7.1f1 的 Metal 路径拒绝实际使用大小查询结果的各类缓冲区探针。Unity 7.0.0b2 的 Metal 路径支持 `Buffer<T>` 和 `RWBuffer<T>` 的大小查询，其余六类缓冲区大小查询探针仍由 HLSLcc 拒绝。编辑器会提供这些 HLSL 方法的签名与实参诊断。[微软的 AppendStructuredBuffer GetDimensions 说明](https://learn.microsoft.com/en-us/windows/win32/direct3dhlsl/sm5-object-appendstructuredbuffer-getdimensions)

## 运行夹具

```sh
npm test
ADA_UNITY_EDITOR_INCLUDES="/path/to/CGIncludes" node tests/hlsl-resource-host/run.cjs
node tests/unity-hlsl-resource-api/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-hlsl-resource-api/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-hlsl-resource-api/run.cjs /path/to/Unity7 7000.0.0b2
```

VS Code 宿主在隔离的 VS Code 配置和临时 Unity 项目中跟踪候选、活动参数、显示的重载和精确诊断范围，并核对打开的源码没有被改写。Unity 夹具在临时 Built-in 项目中编译 127 个 ShaderLab Pass 或 Compute Kernel。Unity 2022.3.62f3 与 6000.7.1f1 各有 83 个编译成功、44 个预期错误，Unity 7000.0.0b2 有 85 个编译成功、42 个预期错误。夹具验收编译结果与诊断，无需在 GPU 上运行这些 Pass 或 Kernel。
