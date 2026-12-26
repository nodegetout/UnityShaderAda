# Shader 变体与共享 include 实机验收

在 macOS arm64 的 Unity 6.7.1f1 中，使用独立临时工程导入 `Assets/VariantSmoke.shader`。该 Shader 的 A、B 两个 Pass 各自定义一个宏，再引用同一个 `Shared.hlsl`。两个 Pass 都声明 `#pragma multi_compile_local _ FEATURE_ON`。

```sh
tests/unity-variant-import/run.sh /Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity 6000.7.1f1
```

脚本在 Unity 中同步编译每种组合，然后读取 Metal 渲染的中心像素，确认 Pass 和关键字均实际改变了共享文件中的编译分支。Editor 返回退出码 0，日志记录了以下结果。

| Pass | FEATURE_ON | RGB |
| --- | --- | --- |
| A | 关 | 255,0,0 |
| B | 关 | 0,255,0 |
| A | 开 | 255,0,255 |
| B | 开 | 0,255,255 |
