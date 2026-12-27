# HLSL 资源 API 验收

补全、活动参数和诊断共用同一套资源定义。分析以当前 HLSL 程序能解析的接收器类型为准，支持模板元素类型、类型别名和可解析的包含文件。对可以确认的无效调用，分别标记方法名、整个调用、具体实参或下标。返回值的成员和分量继续使用普通的结构体成员与 swizzle 逻辑。

| 资源 | 方法 | 下标 |
| --- | --- | --- |
| `Texture2D`、`Texture2DArray` | `Sample`、`SampleLevel`、`SampleGrad`、`SampleBias`、`SampleCmp`、`SampleCmpLevelZero`、`Gather`、`Load`、`GetDimensions` | 分别为二维和三维整数坐标，包含数组切片时放在最后一维 |
| `TextureCube`、`TextureCubeArray` | 采样方法、`SampleCmp`、`SampleCmpLevelZero`、`Gather`、`GetDimensions`。方向坐标可带数组切片，梯度始终是三维。 | 无 |
| `Texture3D` | `Sample`、`SampleLevel`、`SampleGrad`、`SampleBias`、`Load`、`GetDimensions` | 三维整数坐标 |
| `RWTexture1D`、`RWTexture1DArray`、`RWTexture2D`、`RWTexture2DArray`、`RWTexture3D` | `Load`、`GetDimensions` | 分别为一维、二维、二维、三维和三维的可读写坐标 |
| `Buffer<T>`、`RWBuffer<T>` | `Load`、`GetDimensions` | 标量，返回 `T` |
| `StructuredBuffer<T>`、`RWStructuredBuffer<T>` | `Load`、`GetDimensions`。可写类型另外支持 `IncrementCounter`、`DecrementCounter`。 | 标量，签名分别显示 `const T&` 和 `T&` |
| `ByteAddressBuffer`、`RWByteAddressBuffer` | `Load` 至 `Load4`、`GetDimensions`。可写类型另外支持 `Store` 至 `Store4` 和 SM5 的 `Interlocked*` 方法。 | 无 |
| `AppendStructuredBuffer<T>`、`ConsumeStructuredBuffer<T>` | 分别为 `Append(T)` 和 `Consume()`，两者均支持 `GetDimensions`。 | 无 |

普通纹理采样和 typed `Load` 返回声明的元素类型，`SampleCmp` 返回 `float`，`Gather` 返回由四个红通道样本组成的向量。纹理方法根据资源类型展示有效的 offset、clamp 和 status 参数。`GetDimensions` 的基本纹理签名用 `out uint` 或 `out float` 接收尺寸，对于采样纹理另有指定 mip 并接收 mip 数量的签名。Unity 编译器接受在方法中转换数值类型和截断较宽的输入向量。纹理下标要求与资源匹配的坐标宽度，纹理和缓冲区的下标仍可按 HLSL 规则转换数值类型。[Microsoft 的纹理对象与方法说明](https://learn.microsoft.com/en-us/windows/win32/direct3dhlsl/dx-graphics-hlsl-to-type) · [Gather](https://learn.microsoft.com/en-us/windows/win32/direct3dhlsl/dx-graphics-hlsl-to-gather)

这套分析覆盖表中列出的资源和方法。通道专用 Gather、MSAA 和普通一维采样纹理、Shader Model 6 的泛型 raw buffer 方法留在本轮范围之外。采样阶段、常量偏移、坐标边界和平台后端限制由 Unity 编译器检查。Unity 6.7.1f1 的 Metal 路径拒绝实际使用大小查询结果的各类缓冲区探针。Unity 7.0.0b2 的 Metal 路径支持 `Buffer<T>` 和 `RWBuffer<T>` 的大小查询，其余六类缓冲区大小查询探针仍由 HLSLcc 拒绝。编辑器会提供这些 HLSL 方法的签名与实参诊断。[微软的 AppendStructuredBuffer GetDimensions 说明](https://learn.microsoft.com/en-us/windows/win32/direct3dhlsl/sm5-object-appendstructuredbuffer-getdimensions)

## 运行夹具

```sh
npm test
ADA_UNITY_EDITOR_INCLUDES="/path/to/CGIncludes" node tests/hlsl-resource-host/run.cjs
node tests/unity-hlsl-resource-api/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-hlsl-resource-api/run.cjs /path/to/Unity7 7000.0.0b2
```

VS Code 宿主在隔离的 VS Code 配置和临时 Unity 项目中跟踪候选、活动参数、显示的重载和精确诊断范围，并核对打开的源码没有被改写。Unity 夹具在临时 Built-in 项目中编译 90 个 ShaderLab Pass 或 Compute Kernel。Unity 6.7.1f1 有 57 个编译成功、33 个预期错误，Unity 7.0.0b2 有 59 个编译成功、31 个预期错误。夹具验收编译结果与诊断，无需在 GPU 上运行这些 Pass 或 Kernel。
