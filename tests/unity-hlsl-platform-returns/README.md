# HLSL 平台返回类型验收

共享 HLSL 用函数式宏和 `##` 标记拼接选择 `Platform::Make` 的 `typedef` 返回类型。Metal 默认返回 `float2`，`ADA_FORCE_PORTABLE` 切换到 `float`。`Platform::Pick(Platform::Make(...))` 的重载和返回字段需要随这个类型切换。ShaderLab 通过关键字走两个分支，Compute 通过两个 Kernel 的 pragma 宏走两个分支。

```sh
npm run compile
ADA_PLATFORM_HOST=1 node tests/unity-hlsl-platform-returns/run.cjs /path/to/Unity 6000.7.1f1
```

Unity 2022.3.62f3、6000.7.1f1 和 7000.0.0b2 的 Metal Editor 都读回 ShaderLab 红通道 `22,12` 和 Compute 缓冲区 `22,12`。隔离 VS Code 在同一共享头文件切换 Shader Pass、Compute Kernel、Metal 和 D3D11 预览上下文，同时检查活动签名、调用悬停、F12、返回字段 F12 及失活调用。D3D11 检查来自 VS Code 的宏投影。原生验证使用 Metal 和强制分支的对照。

Rider 2026.3.2 另复测了 [原复合表达式对照](../../docs/rider-expression-acceptance.md) 的 ShaderLab 第 16 行和 Compute 第 10 行。光标放在算术用例的 `Build` 函数名内，使用 Quick Documentation 快捷键和 View 菜单动作均未捕获可读文档弹窗。临时 C# XML 文档正对照也未显示可读弹窗，文件已恢复。此次复测保留 Rider 悬停对齐结论为待确认，UnityShaderAda 的悬停通过隔离宿主校验。

## 1.0.1 编译器宏补全

同一条 `#if defined(SHADER_API_METAL)` 作为宿主补全位置。未手动指定 API 时，以及从 Shader Pass 切换 Metal／D3D11 和两个 Compute Kernel 后，候选均包含目录里的图形 API 和平台宏。运行上面的 `ADA_PLATFORM_HOST=1` 命令可同时检查活动重载、返回字段和宏候选。

本轮重新运行 Unity 2022.3.62f3、6000.7.1f1 和 7000.0.0b2 的 Metal 实测，三个版本的 Shader 和 Compute 均读回 `22,12`。Rider 2026.3.2 的同文件补全尝试未捕获候选列表，公开帮助记载的宏补全仍待本机复核。 [Rider 变体与宏补全](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html)

## 1.0.3 共享 HLSL 快速文档

隔离 VS Code 在同一份头文件比较 Macro Expansion Preview、`Shape` 的声明与底层类型、`Pick` 和 `Make` 的签名和来源。Metal Pass、D3D11 编辑投影、Shader 关键字及两个 Compute Kernel 共同验证 `ADA_USE_WIDE` 的 `1`／`0`、`float2`／`float` 与对应重载。图形 API 切换后继续校验平台宏候选和失活调用的定义结果。

Unity 2022.3.62f3、6000.7.1f1 和 7000.0.0b2 的原生 Metal 回归三次均得到 `shader=22,12 compute=22,12`。同一轮 Rider 对照记录了 `Blend` 以外的 HLSL 符号文档，以及在 Shader Pass 和 Compute 文件上下文下实际插入 Vulkan 宏的结果。 [Rider 同夹具记录](../../docs/rider-shared-hlsl-quick-documentation.md)
