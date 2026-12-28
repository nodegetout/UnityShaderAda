# ShaderLab 参数补全实机验收

隔离 VS Code 验证 `Name`、`LOD`、`AlphaToMask` 和双面 Stencil 指令的悬停范围，以及 Stencil 两类值的候选。宿主将 `Blend One Zero` 的源因子替换为 `SrcAlpha`，将 `AlphaToMask On` 改为 `Off`，两处行尾注释均保留。

Unity 6000.7.1f1 与 7000.0.0b2 的 Metal Editor 分别导入宿主保存的 Shader 并执行 Pass。默认变体读回 RGBA(0, 0, 255, 255)，启用 `PREVIEW_RED` 后读回 RGBA(255, 0, 0, 255)。实际验证了着色器可编译和执行。预览夹具未启用 MSAA，因此覆盖率行为不在本测试范围中。

Rider 2026.3.2 在同一份 Shader 的 `AlphaToMask` 上执行 View 菜单的 Quick Documentation，未取得可读文档内容。该项保留同场景对照待验收。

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
