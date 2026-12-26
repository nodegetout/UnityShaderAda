# Unity Shader Pass 预览实测

在 macOS arm64、Apple M4 Pro 的 Metal 后端，Unity 6000.7.1f1 和 7000.0.0b2 均通过桥接与 VS Code 联测。

```sh
node tests/unity-live-render/run.cjs \
  /Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity 6000.7.1f1
```

测试向临时工程中的桥接器发送同一 Shader Pass 的两次预览请求，并解码返回 PNG。两个 128×128 图像的中心像素分别为蓝色 RGBA(0, 0, 255, 255) 和启用局部关键字 `PREVIEW_RED` 后的红色 RGBA(255, 0, 0, 255)。故意写坏的 Shader 返回真实编译诊断。无效 Pass、缺失 Pass、缺失哈希与过期哈希均被拒绝。源文件在测试前后的 SHA-256 一致。

加上 `ADA_LIVE_HOST=1` 可从隔离 VS Code 发起同样的渲染请求，验证两张图的像素、复用的侧边预览标签页与 Problems 定位。先运行 `npm run compile`，或用 `ADA_EXTENSION_ROOT` 指向已安装的 VSIX 目录。

加上 `ADA_AUTO_PREVIEW_HOST=1` 可验证保存后的自动刷新。此模式只在临时 Unity 工程复制一份已发布的预览响应供宿主读取。测试确认未保存编辑、无关 Shader 和关闭预览后的保存不触发渲染，且保存 include 或 Shader 分别获得预期的实际新像素。

预览使用临时 Material、Unity 的白色输入纹理和离屏目标，覆盖单个屏幕空间 Pass。场景照明、材质资产的自定义属性、渲染管线和其他图形后端未参与本次测试。实测 API 的渲染目标恢复要求见 [Unity Graphics.Blit](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Graphics.Blit.html)。
