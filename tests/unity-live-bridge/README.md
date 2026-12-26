# UnityShaderAda 实时 Shader 测试桥

本机 Unity 6000.7.1f1、macOS arm64、Metal 的临时工程实测命令：

```sh
node tests/unity-live-bridge/run.cjs /Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity 6000.7.1f1
```

脚本把桥接包和测试 Shader 写入新的临时工程，启动一个 Unity Editor，通过本地队列执行请求，最后终止此次启动的进程。成功时输出 `ADA_CHECK`。测试验证 heartbeat、Pass 检查、关键字编译、错误诊断、过期源码哈希、Pass 范围、路径穿越、符号链接防护及源码哈希保持。临时工程路径和日志会在运行时输出。
