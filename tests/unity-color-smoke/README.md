# ShaderLab 颜色保存的 Unity 实机验证

把 VS Code 宿主输出的 `PropertyColors.shader` 传给脚本。它将文件复制到临时工程，在 Unity 中导入资源，同步编译首个 Pass，并核对输入文件和工程副本一致。

```sh
tests/unity-color-smoke/run.sh /path/to/PropertyColors.shader \
  /Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity 6000.7.1f1
```

用 VS Code 保存后的夹具在 Unity 6000.7.1f1、macOS arm64、Metal 上通过。资源名称是 `Fixtures/PropertyColors`，Unity Material 读到 `_Tint = (0.125, 0.750, 0.250, 0.900)`，以及保留 HDR 属性标记的 `_Bright = (4.000, 2.000, 0.500, 1.000)`。`_Vector` 保持 Vector 类型。实测项目和 Editor 的活动颜色空间均为 Gamma。在该配置中，Material API 读取的通道与 Shader 文件数值一致。这次验收未覆盖 Linear 配置或最终渲染色值。
