# UnityShaderAda 实时 Shader 测试桥

本机 Unity 6000.7.1f1、macOS arm64、Metal 的临时工程实测命令：

```sh
node tests/unity-live-bridge/run.cjs /Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity 6000.7.1f1
```

脚本把桥接包和测试 Shader 写入新的临时工程，启动一个 Unity Editor，通过本地队列执行请求，最后终止此次启动的进程。成功时输出 `ADA_CHECK`。测试验证 heartbeat、Pass 检查、有效和无效关键字、错误诊断、过期源码哈希、Pass 范围、路径限制及源码哈希保持。临时工程路径和日志会在运行时输出。

加上 `ADA_LIVE_HOST=1` 可在同一临时工程中启动隔离的 VS Code，实测选择变体、发现 Pass、编译返回、Problems 源码定位和未保存文档处理。先运行 `npm run compile`，或通过 `ADA_EXTENSION_ROOT` 指向从 VSIX 安装的扩展目录。可用 `VSCODE_EXECUTABLE` 指定 VS Code 路径。
