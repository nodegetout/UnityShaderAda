# HLSL 平台返回类型验收

共享 HLSL 用函数式宏和 `##` 标记拼接选择 `Platform::Make` 的 `typedef` 返回类型。Metal 默认返回 `float2`，`ADA_FORCE_PORTABLE` 切换到 `float`。`Platform::Pick(Platform::Make(...))` 的重载和返回字段需要随这个类型切换。ShaderLab 通过关键字走两个分支，Compute 通过两个 Kernel 的 pragma 宏走两个分支。

```sh
npm run compile
ADA_PLATFORM_HOST=1 node tests/unity-hlsl-platform-returns/run.cjs /path/to/Unity 6000.7.1f1
```

Unity 2022.3.62f3、6000.7.1f1 和 7000.0.0b2 的 Metal Editor 都读回 ShaderLab 红通道 `22,12` 和 Compute 缓冲区 `22,12`。隔离 VS Code 在同一共享头文件切换 Shader Pass、Compute Kernel、Metal 和 D3D11 预览上下文，同时检查活动签名、调用悬停、F12、返回字段 F12 及失活调用。D3D11 检查来自 VS Code 的宏投影。原生验证使用 Metal 和强制分支的对照。

Rider 2026.3.2 另复测了 [原复合表达式对照](../../docs/rider-expression-acceptance.md) 的 ShaderLab 第 16 行和 Compute 第 10 行。光标放在算术用例的 `Build` 函数名内，使用 Quick Documentation 快捷键和 View 菜单动作均未捕获可读文档弹窗。临时 C# XML 文档正对照也未显示可读弹窗，文件已恢复。此次复测保留 Rider 悬停对齐结论为待确认，UnityShaderAda 的悬停通过隔离宿主校验。
