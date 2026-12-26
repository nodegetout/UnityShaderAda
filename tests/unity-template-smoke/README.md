# Shader 模板实机验收

运行器从当前构建生成五种模板，在临时目录重用现有 Unity 导入与编译夹具。每个模板独立启动 Editor 并验证日志标记。

```sh
npm run compile
node tests/unity-template-smoke/run.cjs \
  /Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity \
  /Applications/Unity/Hub/Editor/7000.0.0b2/Unity.app/Contents/MacOS/Unity
```

验收检查 Built-in、URP 和 HDRP 的材质 Pass 编译，Compute Shader 则验证 kernel 与线程组，实际 dispatch 后将预设缓冲区值改为 0。此验收不包含场景渲染截图或跨设备验证。

| 生成模板 | Unity / 渲染环境 | 结果 |
| --- | --- | --- |
| Built-in Unlit | 6000.7.1f1 / Metal | 导入及 Pass 0 编译通过 |
| Built-in Surface | 6000.7.1f1 / Metal | 生成 4 个 Pass，Pass 0 编译通过 |
| Compute | 6000.7.1f1 / Metal | WriteIndex 的线程组为 1 × 1 × 1，dispatch 后读回 0 |
| URP Unlit | 7000.0.0b2 / URP 17.7.0 / Metal | 激活 URP 后导入及 Pass 0 编译通过 |
| HDRP Unlit | 7000.0.0b2 / HDRP 17.7.0 / Metal | 激活 HDRP 后导入及 Pass 0 编译通过 |
