# Unity Shader 功能对标与验收

以 UnityShaderAda 0.4.0 为基线。ShaderlabVSCode 已由 Omni Shader Tools for Unity 接续。对标覆盖其公开的 Basic、Pro、Enterprise 功能，以及 VS Code ShaderLab Kit、Unity Shader 和 Rider 公布的 Unity Shader 工作流。用可复现输入比对功能结果，记录插件版本、Unity 版本、管线和平台。

- [ShaderlabVSCode 继任说明](https://marketplace.visualstudio.com/itemdetails?itemName=amlovey.shaderlabvscodefree)
- [Omni Shader Tools for Unity](https://marketplace.visualstudio.com/items?itemName=amlovey.amlovey-omnishader-vsc)
- [ShaderLab Kit](https://marketplace.visualstudio.com/items?itemName=rgx-studio.shaderlab-kit)
- [Unity Shader](https://marketplace.visualstudio.com/items?itemName=ashiqi.unityshader)
- [Rider 的 Unity Shader 开发](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html)
- [Rider Frame Viewer](https://www.jetbrains.com/help/rider/Frame_Viewer.html)

| 能力 | 0.4.0 基线 | 后续验收 |
| --- | --- | --- |
| 编辑器基础 | 高亮、折叠、注释和括号配对、分层大纲、面包屑、基础诊断 | 测试常见属性、Pass 和 HLSL 边界，补颜色预览及编辑、Uniform 和内置符号语义高亮 |
| 模板、片段与格式化 | 基础关键字补全 | 创建、插入并导入编译 Built-in、URP 和适用的 HDRP 模板；验证文档和选区格式化、Tags、CBUFFER 和预处理缩进 |
| 智能补全及文档 | 当前 Pass 的符号、宏、显式关键字与包路径；源码悬停 | Unity/HLSL 内置与 URP/HDRP 文档、UNITY_VERSION、文档注释、签名帮助、重载、成员和语义补全；常见 ShaderLab 参数和值 |
| Compute | 可作为 HLSL 文档打开 | 补全并导航 #pragma kernel，缺定义时精确诊断，验证内核宏和变体及 GPU Dispatch 结果 |
| 变体与共享 include | 命名关键字组、手选 Pass、活动分支补全、F12 和灰显 | 平台、图形 API 和编译阶段上下文，include 提供的 pragma、复杂宏、被抑制关键词及分支诊断 |
| 项目导航与检索 | 函数、入口及 include 跳转 | UsePass 和 Fallback 的补全与跳转、工作区符号搜索，索引缺失时保守降级 |
| 引用与重命名 | 大纲与部分定义导航 | 按作用域查找 HLSL 和 ShaderLab 引用，重命名更新正确引用并保留 UsePass 大小写 |
| 编辑期检查 | 缺失 include、入口和版本诊断 | 类型、参数数目、拼写、未使用声明、精度、移动平台及复杂度建议 |
| C# / Unity 集成 | 识别工程与 Unity Editor 路径 | Shader.Find 补全、导航、引用及跨语言重命名；多工作区工程隔离 |
| Unity 编译与 Live Testing | 独立脚本验证 Unity 导入、编译及渲染 | 在 VS Code 接收真实编译诊断；可选择运行 Shader/Pass 并查看结果；识别过期诊断 |
| 帧分析与源码调试 | 测试可读回代表性渲染像素 | Windows 环境读取 RenderDoc 快照，显示 draw calls、纹理和顶点数据；有调试符号时，支持顶点和片元断点、单步和原始源码映射 |

每项在独立测试分支实施，提交单元测试和宿主或 Unity 实机结果。先补 Compute 与项目导航，再推进语义索引、格式化和跨语言引用。日志定位与编译回传并行推进。Rider Frame Viewer 官方验收范围为 Windows Unity 项目以及顶点、片元阶段，完整对标需要符合该范围的运行环境和帧捕获样例。
