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

### 0.1.0 实测范围

| Editor | VS Code 扩展宿主 | Unity Editor |
| --- | --- | --- |
| 2019.4.41f2 | 从用户 Shader 跳到本机 `UnityShaderUtilities.cginc` 的函数定义 | 此机缺少 Intel 程序运行支持，Editor 启动受阻 |
| 2022.3.62f3 | 自动发现外置盘 Editor 并跳到内置函数；Shader 悬停显示工程版本和管线 | Built-in Shader 在 `-noUpm` 下导入并同步编译 Pass 0 |
| 6000.7.1f1 | 从 URP 17.7.0 入口 include 跳到 `SpaceTransforms.hlsl` | Shader 和相对 include 导入，Metal Pass 编译通过 |
| 7000.0.0b2 | 在旧 Shader 上定位 Surface 指令；从 HDRP include 链跳到 `GetObjectAbsolutePositionWS` | 分别激活 URP、HDRP 17.7.0，两种管线的独立 Shader 均完成导入和 Metal Pass 编译 |

[Unity 7 Beta HDRP 测试与复现步骤](tests/unity7-hdrp-import/README.md)。以上为 macOS 实测，运行在活动管线下的编译用例覆盖单个材质变体。版本边界的单元测试使用固定项目配置。
