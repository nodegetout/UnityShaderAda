# Unity Shader Pass 预览实测

在 Unity 6000.7.1f1、macOS arm64、Apple M4 Pro 的 Metal 后端通过。

```sh
node tests/unity-live-render/run.cjs \
  /Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity 6000.7.1f1
```

测试向临时工程中的桥接器发送同一 Shader Pass 的两次预览请求，并解码返回 PNG。两个 128×128 图像的中心像素分别为蓝色 RGBA(0, 0, 255, 255) 和启用局部关键字 `PREVIEW_RED` 后的红色 RGBA(255, 0, 0, 255)。故意写坏的 Shader 返回真实编译诊断。无效 Pass、缺失 Pass、缺失哈希与过期哈希均被拒绝。源文件在测试前后的 SHA-256 一致。

预览使用临时 Material、Unity 的白色输入纹理和离屏目标，覆盖单个屏幕空间 Pass。场景照明、材质资产的自定义属性、渲染管线和其他图形后端未参与本次测试。实测 API 的渲染目标恢复要求见 [Unity Graphics.Blit](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Graphics.Blit.html)。
