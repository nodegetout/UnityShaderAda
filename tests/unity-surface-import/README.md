# Surface Shader 版本边界

同一份手写 Lambert Surface Shader 放在独立临时工程中，强制导入后检查生成的 Pass、同步编译结果和 Shader 错误。7.0 用例要求编译器明确报告 Surface Shader 已停止支持。

```sh
tests/unity-surface-import/run.sh /Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity 6000.7.1f1
tests/unity-surface-import/run.sh /Applications/Unity/Hub/Editor/7000.0.0b2/Unity.app/Contents/MacOS/Unity 7000.0.0b2
```

在 macOS arm64 上验证：

| Editor | 实测结果 |
| --- | --- |
| 6000.7.1f1 | 生成 4 个 Pass，同步编译 Pass 0，Shader 无错误 |
| 7000.0.0b2 | 没有成功编译表面着色器。日志在 `Assets/Smoke.shader(6)` 的 `#pragma surface` 上报告 `Surface shaders are no longer supported`。Editor 仍返回带错误的 Shader 资产 |

测试验证导入和编译，不渲染场景。运行时打印临时工程及原始 Editor 日志路径。
