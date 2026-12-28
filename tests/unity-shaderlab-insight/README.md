# ShaderLab 参数补全实机验收

隔离 VS Code 验证 `Name`、`LOD`、`AlphaToMask` 和双面 Stencil 指令的悬停范围，以及 Stencil 两类值的候选。宿主将 `Blend One Zero` 的源因子替换为 `SrcAlpha`，将 `AlphaToMask On` 改为 `Off`，两处行尾注释均保留。

Unity 6000.7.1f1 与 7000.0.0b2 的 Metal Editor 分别导入宿主保存的 Shader 并执行 Pass。默认变体读回 RGBA(0, 0, 255, 255)，启用 `PREVIEW_RED` 后读回 RGBA(255, 0, 0, 255)。实际验证了着色器可编译和执行。预览夹具未启用 MSAA，因此覆盖率行为不在本测试范围中。

Rider 2026.3.2 在同一份 Shader 的 `AlphaToMask` 上执行 View 菜单的 Quick Documentation，未取得可读文档内容。该项保留同场景对照待验收。

## 1.0.2 渲染状态大纲与面包屑

用下面同一份夹具检查 VS Code 文档符号的嵌套层级、指令关键字的跳转位置和操作数范围。分别验证同一行的 `Cull`、`ZWrite`、Pass 下的 `Blend`、`AlphaToMask` 和 Stencil 下的 `CompFront`、`PassBack`。1.0.1 基线缺少 `Cull` 节点，1.0.2 宿主通过。

再次将宿主保存的文件传给 Unity 6000.7.1f1 与 7000.0.0b2。两版 Metal Editor 均编译通过，默认蓝色和 `PREVIEW_RED` 红色读回一致。

[Rider 同夹具对照结果](../../docs/rider-quick-doc-macro-comparison.md)

```sh
npm run compile
ADA_SHADERLAB_INSIGHT_TEST=1 ADA_UNITY_VERSION=6000.7.1f1 \
  ADA_SHADERLAB_INSIGHT_RESULT=/tmp/ada-shaderlab-insight/Preview.shader \
  node test/host/run.cjs
ADA_RENDER_FIXTURE=/tmp/ada-shaderlab-insight/Preview.shader \
  node tests/unity-live-render/run.cjs \
  /Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity 6000.7.1f1
ADA_RENDER_FIXTURE=/tmp/ada-shaderlab-insight/Preview.shader \
  node tests/unity-live-render/run.cjs \
  /Applications/Unity/Hub/Editor/7000.0.0b2/Unity.app/Contents/MacOS/Unity 7000.0.0b2
```
