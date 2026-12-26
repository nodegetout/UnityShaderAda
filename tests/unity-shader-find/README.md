# Unity Shader 名称引用实机测试

在 Unity 6000.7.1f1、macOS arm64、Metal 下通过。脚本在临时工程中验证以下引用：

- C# 通过 `Shader.Find("Hidden/UnityShaderAda/NameSource")` 取得与导入资源相同的 Shader 对象。
- ShaderLab 的 `UsePass` 使使用者材质能找到 `FORWARD`，该 Pass 同步编译成功。
- 使用者的 `Fallback` 也引用同名 Shader，参与资源导入。

脚本随后在临时工程将声明、C# 字符串、`UsePass` 和 `Fallback` 的名称统一改为 `NameSourceRenamed`。再次运行 Editor 后，新名称与 Pass 通过同一组检查，旧名称无法被 `Shader.Find` 解析。夹具只检查资源解析和一个 Metal Pass，Fallback 作为实际渲染路径的触发留给独立测试。

```sh
tests/unity-shader-find/run.sh /Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity 6000.7.1f1
```

预期输出为 `PASS original 6000.7.1f1` 和 `PASS renamed 6000.7.1f1`。每次 Editor 运行的日志路径随输出提供。
