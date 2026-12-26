# Unity 7 Beta URP Shader 导入

Unity `7000.0.0b2` 和内置 URP `17.7.0` 在 macOS arm64 / Apple M4 Pro / Metal 上通过。Editor 和脚本均返回退出码 0。

```sh
tests/unity7-urp-import/run.sh /Applications/Unity/Hub/Editor/7000.0.0b2/Unity.app/Contents/MacOS/Unity
```

脚本在新的临时项目中执行，启动时输出项目和 Editor 日志路径。测试创建并激活 `UniversalRenderPipelineAsset`，确认解析到内置 URP 包，然后强制重新导入使用 `Core.hlsl` 和 `TransformObjectToHClip` 的 Shader。测试确认 URP Pass 对当前设备可用，且同步编译完成、无 Shader 编译错误。

成功日志包含以下标记：

```text
URP_SMOKE_ACTIVE com.unity.render-pipelines.universal 17.7.0 BuiltIn
UNITY_URP_SHADER_IMPORT_PASS 7000.0.0b2 17.7.0
```

覆盖范围限于一个 Metal 材质变体的导入和编译。包管理器将 URP 解析为内置包，其传递依赖 `com.unity.searcher@4.9.5` 由 Unity 包注册表提供。
