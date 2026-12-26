# ShaderLab 参数补全实机验收

隔离 VS Code 将 `Blend One Zero` 的源因子替换为 `SrcAlpha`，保留 `Zero` 与行尾注释。Unity 6000.7.1f1 Metal 导入该文件并执行 Pass，默认状态读回蓝色，启用 `PREVIEW_RED` 状态读回红色。测试使用独立临时工程。

```sh
npm run compile
ADA_SHADERLAB_INSIGHT_TEST=1 ADA_UNITY_VERSION=6000.7.1f1 \
  ADA_SHADERLAB_INSIGHT_RESULT=/tmp/ada-shaderlab-insight/Preview.shader \
  node test/host/run.cjs
ADA_RENDER_FIXTURE=/tmp/ada-shaderlab-insight/Preview.shader \
  node tests/unity-live-render/run.cjs \
  /Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity 6000.7.1f1
```
