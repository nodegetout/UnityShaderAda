# Unity 7 Beta HDRP Shader 导入

Unity `7000.0.0b2` 的内置 HDRP `17.7.0` 在 macOS arm64、Apple M4 Pro 和 Metal 上实测通过。Editor 和脚本的退出码均为 0。

```sh
tests/unity7-hdrp-import/run.sh /Applications/Unity/Hub/Editor/7000.0.0b2/Unity.app/Contents/MacOS/Unity
```

脚本运行于独立临时项目，并输出项目和 Editor 日志路径。Editor 将 HDRP 解析为内置包，并通过 `ShaderIncludeImporter` 导入 HDRP 的 `ShaderVariables.hlsl` 和 `ShaderVariablesFunctions.hlsl`。样例直接包含前者，片元入口调用后者定义的 `GetObjectAbsolutePositionWS`。

测试创建并激活 `HDRenderPipelineAsset`，确认活动管线后重新导入 Shader。它检查 `HDRenderPipeline` 标签、当前设备支持和同步编译状态，且 Shader 编译没有报错。

```text
HDRP_SMOKE_ACTIVE com.unity.render-pipelines.high-definition 17.7.0 BuiltIn
UNITY_HDRP_SHADER_IMPORT_PASS 7000.0.0b2 17.7.0
```

范围限于一个 Metal 材质变体的导入和编译。Unity 从包注册表或本地缓存解析其传递依赖 `com.unity.searcher@4.9.5`。
