# UnityShaderAda
开发UnityShaderVSCode插件，支持2019.4+的版本

[开发计划与 Unity 版本兼容矩阵](docs/development-plan.md)

## 安装与使用

在 VS Code 的扩展视图中选择「从 VSIX 安装」，再打开一个包含 `Assets/` 和 `ProjectSettings/` 的 Unity 工程。在 `.shader` 文件中，将光标放在 `#pragma vertex` 的入口名、函数调用或 include 路径上，按 F12 查看定义。在 Shader 名称上悬停可查看 Editor 版本及 Graphics、Quality 管线设置。

当前版本提供 Pass 局部与共享代码块导航、include 路径补全、大纲、折叠和基础诊断。macOS 会检查标准 Hub 安装及 Hub 登记的外置 Editor；Windows 检查默认 Hub 目录。其他安装布局可通过 `unityShaderAda.editorIncludes` 指定对应 Editor 的 `CGIncludes` 目录。函数导航使用声明文本和 include 顺序，变体选择、重载类型匹配、跨工程重构仍在开发计划中。

## 开发与验证

需要 Node.js 20 和 npm。在仓库根目录运行：

```sh
npm ci
npm test
npm run test:host
npm exec --yes --package=@vscode/vsce@3.2.2 -- vsce package
```

`npm test` 编译 TypeScript 并运行独立单元测试。`test:host` 使用临时用户配置和临时项目启动 VS Code，验证 F12、跨文件跳转和未保存文档。它默认使用 macOS 的 VS Code，可通过 `VSCODE_EXECUTABLE` 指定其他安装的可执行文件。

[Unity Editor 实机测试记录](tests/unity-import/results/) · [Unity 7 Beta URP 测试与复现步骤](tests/unity7-urp-import/README.md)
