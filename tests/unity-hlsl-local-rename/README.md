# HLSL 局部改名实机验收

Unity 6.7.1f1 在 Metal 上导入 Shader、编译 `LocalRename` Pass，渲染 4 × 4 线性纹理并读取中心 RGBA 像素。原版与改名后的 Shader 使用独立临时工程。

样例覆盖 `EvaluateMain` 的参数 `shade`、同名内层变量和结构体成员、`for` 声明 `index`，以及 `Shared.hlsl` 中其他函数的独立局部变量 `shade`。改名后两个文件应当保留原文件名。将 VS Code 生成的副本目录传给脚本即可比较。

```sh
tests/unity-hlsl-local-rename/run.sh \
  /Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity \
  /path/to/renamed/Assets
```

省略第二个参数时只验证原版。原版实测 RGBA 为 `255,0,255,255`。

隔离的 VS Code 扩展宿主将参数改为 `primaryShade`、内层局部改为 `shadowShade`、循环变量改为 `sampleIndex`，并将 include 内的局部变量改为 `includeShadeValue`。结构体成员 `shade` 保持其原名。使用 VS Code 实际保存的两份文件进行 Metal A/B，两个 Unity 批处理均退出 0。

```text
ORIGINAL 255,0,255,255
RENAMED 255,0,255,255
PASS original and renamed pixels match
```
