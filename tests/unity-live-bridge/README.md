# UnityShaderAda 实时 Shader 测试桥

本机 Unity 6000.7.1f1、macOS arm64、Metal 的临时工程实测命令：

```sh
node tests/unity-live-bridge/run.cjs /Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity 6000.7.1f1
```

脚本把桥接包和测试 Shader 写入新的临时工程，启动一个 Unity Editor，通过本地队列执行请求，最后终止此次启动的进程。成功时输出 `ADA_CHECK`。测试验证 heartbeat、Pass 检查、有效和无效关键字、错误诊断、过期源码哈希、Pass 范围、路径限制及源码哈希保持。临时工程路径和日志会在运行时输出。

加上 `ADA_LIVE_HOST=1` 可在同一临时工程中启动隔离的 VS Code，实测选择变体、发现 Pass、编译返回、Problems 源码定位和未保存文档处理。先运行 `npm run compile`，或通过 `ADA_EXTENSION_ROOT` 指向从 VSIX 安装的扩展目录。可用 `VSCODE_EXECUTABLE` 指定 VS Code 路径。

## Unity 7 Beta 联测

使用 Unity `7000.0.0b2`、macOS arm64、Apple M4 Pro 的 Metal 后端和从 VSIX 安装的 UnityShaderAda 0.7.0 联测通过。

```sh
ADA_LIVE_HOST=1 ADA_EXTENSION_ROOT=/path/to/installed/nodegetout.unity-shader-ada-0.7.0 \
  node tests/unity-live-bridge/run.cjs \
  /Applications/Unity/Hub/Editor/7000.0.0b2/Unity.app/Contents/MacOS/Unity 7000.0.0b2
```

VS Code 将选中的 `LIVE_RED` 变体交给 Unity 编译，将真实的编译错误定位到 `Assets/Broken.shader:14`，并验证旧诊断清理和拒绝编译未保存源码。桥接测试另验证了哈希、Pass 和路径边界，两个 Shader 的磁盘内容均保持原样。

此临时工程的 Graphics Settings 未分配渲染管线资产，仅对独立的 HLSL Pass 做同步编译。实际场景渲染、活动 URP 或 HDRP 资产和其他图形后端未纳入此次联测。

Set `ADA_LIVE_AUTO_COMPILE=1` to exercise Compile on Save in the isolated VS Code host with the live Unity Editor. The test saves a separate temporary Shader fixture, checks the real Problems diagnostic line and the selected Pass and keyword request, and verifies that fixing or superseding a save updates the diagnostics. It also checks that unsaved edits and disabled automatic compilation do not send a request and that manual compilation is still available.

Set `ADA_LIVE_COMPUTE_SAVE=1` to exercise Compute shader Compile on Save with the same live Unity and isolated VS Code setup. The test writes two temporary Compute shader fixtures. It checks a single Kernel's real compiler error span and cleanup after fixing the source, final-save precedence, quiet behavior with the setting disabled or unsaved edits, and the requirement to select a Kernel when more than one is declared.

Set `ADA_LIVE_INCLUDE_SAVE=1` to verify manual Compute compilation and shared include save compilation. The host verifies a manual Kernel with Compile on Save disabled, a nested Shader include, a direct Compute include, multiple possible owners, and an explicitly selected Compute Kernel. Compiler diagnostics use the physical include path and line. Live Testing 0.8.0 advertises include support and the host sends the saved include path and digest alongside the owning asset. The Unity Editor imports the saved source before compiling on its active backend. A conditional Compute include can still encounter Unity's cached result when its dependency is absent from the importer's graph. Keep that platform-dependent case separate from the verified direct Compute and nested Shader include cases.
