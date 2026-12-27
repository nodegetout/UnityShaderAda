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


## 0.5.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| Compute 内核 | 隔离 VS Code 验证内核补全、跳转、大纲和缺失诊断。Unity 6.7.1f1 Metal 导入并 Dispatch 两个内核，分别读回 17 和 29、29。每个内核使用不同的行尾宏及线程组。 |
| ShaderLab 名称 | 隔离 VS Code 验证 Fallback、UsePass 补全和定义跳转，未保存的 Pass 重命名同步到工作区符号搜索。 |
| 签名帮助 | 隔离 VS Code 验证从 include 读取重载、嵌套调用中正确标出当前参数。重载匹配目前以参数位置和数量为依据。 |
| Unity 编译日志 | Unity 7 Beta 的 Surface Shader 报错导入 VS Code Problems，定位到第 6 行；验证跨项目日志、路径越界、重复报告与清除功能。当前入口为用户选取日志，Live Testing 与持续同步待实现。 |

其余矩阵条目继续验收，尤其是完整 HLSL 类型与作用域索引、引用和重命名、格式化、模板、Unity 材质和编译联动，以及 Windows 帧分析和源码调试。


## 0.6.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| ShaderLab 名称引用与重命名 | 隔离宿主验证 Shader 声明、UsePass 前缀、Fallback 和 C# 字面量的引用合并。重命名保留 Pass 的 UsePass 大写形式。测试覆盖重名拒绝、未保存版本以及只读包缓存和路径边界。 |
| Shader.Find 路径 | 无其他 Unity/C# 扩展的宿主通过 C# 字面量补全和 F12，涵盖 Shader 名、常规字面量和逐字字面量解析。编译时常量求值、符号绑定与动态字符串留待后续验收。 |
| Unity 6.7 实机重构 | 由 VS Code 在临时工程生成并保存 Shader/Pass 重命名，Unity 6.7.1f1 随后用 Shader.Find 得到新 Shader，找不到旧名称，并同步编译 UsePass 导入的 DEPTHONLY。 |
| 格式化 | 隔离 VS Code 测试文档、选区、CRLF、预处理缩进与 HLSL 制表符。用最小行首缩进编辑保持选区外代码。 |

下一阶段继续完善 HLSL 语义作用域、重载与成员分析，并为跨语言重构补真实 C# 符号绑定。Live Testing、平台宏与 Windows 帧分析仍按矩阵验收。

## 0.7.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| 模板与片段 | 隔离 VS Code 验证片段和创建未保存 Shader 或 Compute 文档。Unity 6.7.1f1 Metal 编译 Built-in Unlit、Surface 的 Pass 0，并 Dispatch Compute 内核读回 0。Unity 7.0.0b2 Metal 分别激活 URP 17.7.0 和 HDRP 17.7.0 验证 Unlit Pass 0。 |
| Live Testing 的 Pass 编译 | Unity 6.7.1f1 Metal 通过可选 Editor 包接受 VS Code 选择的 Pass 和同名 Pass 的显式变体关键字，回传编译结果和可跳转的诊断。测试覆盖过期源码、无效 Pass、无效关键字和工程路径限制。实时渲染、场景材质关键字、Compute 实时编译与其他运行环境待验收。 |

[模板复现步骤](../tests/unity-template-smoke/README.md) · [实时编译复现步骤](../tests/unity-live-bridge/README.md)

## 0.8.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| ShaderLab 颜色 | VS Code 内置 ShaderLab 和可选 UnityShader 语言模式均验证了 `Color` 色块、RGBA 编辑和注释、换行保留。由 VS Code 生成的 Shader 在 Unity 6.7.1f1 Metal、Gamma 色彩空间下编译，材质四通道与输入吻合，HDR 默认值和 Vector 属性保持各自的值与类型。HDR 色块与 Linear 色彩空间仍待验收。 |
| Unity 7 Beta 实时编译 | 增补 0.7.0 VSIX 与 Unity 7.0.0b2 Metal 的联测，验证独立 HLSL Pass、显式关键字和真实诊断回传。URP、HDRP 及其他平台的实时编译另行验收。 |

[颜色测试复现步骤](../tests/unity-color-smoke/README.md) · [Unity 7 Beta 实时编译记录](../tests/unity-live-bridge/README.md)

## 0.9.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| 图形 API 与着色阶段 | 隔离 VS Code 使用同一 Shader 验证 Metal、Vulkan 和顶点、片元切换触发对应定义跳转及宏补全，自动选项保留未知分支。共享 include 继承选中 Pass 的目标。Unity 6.7.1f1 Metal 实际读取 `(255, 255, 255)`，三个通道分别来自顶点、片元和 Metal 分支。运行环境仍待覆盖其他图形 API、目标平台、着色阶段与 Compute。 |

[图形 API 与阶段的渲染复现步骤](../tests/unity-platform-stage-import/README.md)

## 0.10.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| 使用 Unity 材质进行变体预览 | Unity 6.7.1f1 的真实选择包含局部关键字不同的材质资产和 Renderer 共享材质。VS Code 读取两种选择后分别命中活动定义。测试覆盖重复材质、不同 Shader、空选择、过期源码和不能唯一匹配的关键字组，临时工程中的 Shader 与材质文件校验值一致。全局关键字、自动跟踪 Unity 选择变更和材质 Inspector 待验收。 |

[材质变体的联测复现步骤](../tests/unity-material-selection/README.md)

## 0.11.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 局部符号 | 隔离 VS Code 验证引用、定义和重命名，覆盖函数参数、内层同名变量、成员访问、`for` 作用域、共享 include 和另一 Compute 使用方声明的宏冲突。Unity 6.7.1f1 Metal 使用 VS Code 写出的改名文件编译、渲染，改名前后读回 RGBA 均为 `(255, 0, 255, 255)`。成员、全局变量与函数重载等跨文件符号还需验收。 |
| UNITY_VERSION | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的实际 Shader 编译器分别验证 `202239`、`60070001` 与 `70000000`。隔离的 VS Code 使用相同版本配置验证了悬停与活动版本分支的跳转。 |

[HLSL 局部重构复现步骤](../tests/unity-hlsl-local-rename/README.md) · [版本宏复现步骤](../tests/unity-version-macro/README.md)

## 0.12.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| Unity 实时 Pass 预览 | Unity 6.7.1f1、7.0.0b2 的 Metal 后端分别与隔离 VS Code 验证屏幕空间 Pass 的 128 × 128 PNG 回传。同一个预览面板展示蓝色基线和启用 `PREVIEW_RED` 后的红色结果，两个中心像素均由 Unity 真机渲染。测试还覆盖错误定位、无效 Pass、未保存源码和哈希变化。场景光照、网格、材质输入、自动刷新及其他图形后端的预览待验收。 |

[实时渲染联测步骤](../tests/unity-live-render/README.md)

## 0.13.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| ShaderLab 快速文档与参数 | VS Code 验证结构、属性类型和常见渲染状态的 Unity 参考链接，区分 Stencil 内 `Pass` 与 Pass 块。混合、裁剪、深度和模板测试状态随参数位置提供候选。VS Code 接受 `SrcAlpha` 后保留同一行的 `Zero` 和注释，Unity 6.7.1f1 Metal 编译该文件并分别读回蓝、红变体像素。HLSL 内置函数文档、完整 ShaderLab 命令目录和更多管线上下文待验收。 |

[ShaderLab 快速文档与补全复现步骤](../tests/unity-shaderlab-insight/README.md)

## 0.14.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 跨文件函数 | 隔离 VS Code 验证直接及传递 include、原型、同参数数量的标量与向量重载、独立同名函数和 `#pragma fragment` 入口。测试拒绝名称冲突及类型无法确定的重载调用。Unity 6.7.1f1 Metal 编译 VS Code 保存的重命名版本，三个 Shader 分别读回与原版相同的红、绿、蓝像素。更复杂的表达式类型推导、条件预处理、成员与全局变量仍待验收。 |

[跨文件重构复现步骤](../tests/unity-hlsl-function-rename/README.md)

## 0.15.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| RenderDoc 捕获浏览预览 | VS Code 通过独立 Python 适配器读取动作树分页、当前事件的管线与纹理元数据。macOS 上用模拟回放模块验证了真实扩展宿主、协议、树模型、进程关闭和原文件校验。Windows 原生 `.rdc` 回放以及纹理像素、顶点数据和源码调试均待验收。 |

[回放适配器与 mock 验收步骤](../tools/renderdoc/README.md) · [Rider Frame Viewer 范围](https://www.jetbrains.com/help/rider/Frame_Viewer.html)

## 0.16.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| RenderDoc 绑定纹理预览 | macOS 模拟回放模块与隔离 VS Code 验证了纹理 PNG 回传、默认与指定 mip/切片、预览面板打开及不同子资源的实际 PNG 通道值。README 记录了 PNG 上限、二维纹理范围和临时文件清理。指针或键盘可在面板中读取 PNG 像素。Windows 原生捕获、原始 GPU 像素、顶点数据和 Unity 源码调试均继续待验收。 |

[纹理预览联测步骤](../tools/renderdoc/README.md)

## 0.17.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| Unity 保存后自动预览 | Unity 6.7.1f1 Metal 与隔离 VS Code 联测，保存 include 后真实中心像素由蓝变绿，保存 Shader 后变为品红。未保存编辑、无关 Shader 和关闭面板后的保存均没有新渲染请求。相似目录名、嵌套工程及 Windows 路径边界由单元测试覆盖。 |

[自动预览联测步骤](../tests/unity-live-render/README.md)

## 0.18.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| RenderDoc 顶点输出预览 | 隔离 VS Code 联测 VSOut 分页、选择实例和广播视图、XYZW 坐标及面板关闭和重开。Python 和 TypeScript 单元测试覆盖索引宽度、偏移、基顶点、分页和无效数据。Windows 原生捕获、其他顶点属性及源码调试仍待验收。 |

[顶点输出联测步骤](../tools/renderdoc/README.md)

## 0.19.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| RenderDoc 顶点与片元调试预览 | macOS 隔离 VS Code 与模拟回放模块验证了选择顶点和输出像素、打开捕获源码、编辑器断点、单步、调用栈、输入和每步变量变化。测试覆盖原始顶点索引解析、无效像素和重放资源清理。Windows 原生 Unity 捕获、工作区源码关联、全部变量和原始 GPU 像素仍待验收。 |

[调试联测步骤](../tools/renderdoc/README.md) · [Rider 帧调试范围](https://www.jetbrains.com/help/rider/Frame_Viewer.html)

## 0.20.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 快速参考与内置参数校验 | 24 个内置函数、18 类语义的快速文档及其补全。隔离 VS Code 验证签名、索引语义、现有括号保留、参数片段及宏遮蔽。Unity 6.7.1f1 导入后拒绝同一错误调用，成功编译由 VS Code 补全并保存的修正版、正常版和同名宏版。 |
| RenderDoc Windows 验收夹具 | 增加临时 Unity 项目可用的 D3D11 红蓝索引绘制和验收步骤。Windows 原生捕获与回放待实测。 |

[HLSL 实机验证](../tests/unity-hlsl-builtins/README.md) · [Windows 验收夹具](../tests/renderdoc-native/README.md)

## 0.21.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 语义高亮 | 隔离 VS Code 验证两个 Pass 和独立 Compute 文件的内置函数、语义、Unity 全局变量和宏标记，覆盖同名函数与宏遮蔽、注释、字符串及 UTF-16 范围。 |
| ShaderLab Tags 格式化 | VS Code 验证默认关闭、显式启用、文档与选区、CRLF、注释保留及重复格式化。Unity 6.7.1f1 导入由 VS Code 保存的文件，读取 SubShader Tags、渲染队列并编译命名 Pass。 |
| 0.20.0 的 Unity 2022 回归 | 0.20.0 VSIX 生成的临时测试资产在 Unity 2022.3.62f3 使用 `-noUpm` 编译，正常版、修正版与同名宏版编译成功，错误版产生 `lerp` 参数错误。 |

[Tags 格式化联测](../tests/unity-shaderlab-tags/README.md)

## 0.22.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| 共享 include 变体 | 隔离 VS Code 验证同一 include 在两个 Pass 的变体选择、F12 和宏补全。Unity 6.7.1f1、7.0.0b2 和 2022.3.62f3 Metal 中，Pass A 启用 `FEATURE_ON` 后由红变品红。普通 include 的 Pass B 在 6.7 和 7 Beta 保持绿色，在 2022.3 由绿变青。独立 Shader、物理文件、顺序和两种嵌套路径复现了 2022.3 行为。测试还覆盖缺失来源时保留分支、循环引用和 Unity 2019 项目的选择器边界。 |

[共享变体实测](../tests/unity-pragma-include/README.md) · [Unity 版本对照](../tests/unity-pragma-include-version-controls/README.md) · [Unity pragma 规则](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-PragmaDirectives.html)

## 0.23.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| `#pragma skip_variants` | 隔离 VS Code 验证来自共享 pragma include 的剥离声明只影响当前 Pass，未剥离关键字仍可选，剥离整个必选组后状态栏提示无可用选择。Unity 6.7.1f1 和 2022.3.62f3 Metal 实测默认红色、`KEEP` 绿色。启用 `CUT` 后，剥离 Pass 读回红色，保留 Pass 读回蓝色。 |

[变体剥离实机验证](../tests/unity-variant-skip/README.md)

## 0.24.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| RenderDoc GPU 像素取值 | 隔离 VS Code 和模拟回放验证不同 mip、切片的浮点通道值，含负值和高于 1 的分量，并拒绝过期事件与无效坐标。Python 测试覆盖有符号、无符号整数、MSAA 样本和不支持的格式。Windows 原生回放仍待验收。 |

[像素取值联测步骤](../tools/renderdoc/README.md)

## 0.25.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| 变体声明组合数 | 隔离 VS Code 验证两组声明的精确组合数、跨组同名关键字的上界、必选组完全剥离时的零值，以及 include 缺失时的已知组乘积。Unity 6.7.1f1 Metal 逐次编译并渲染 2 × 3 组合，得到六种不同的 RGB。 |

[组合数实机验证](../tests/variant-combinations-unity/README.md)

## 0.26.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| Compute Kernel 上下文 | 隔离 VS Code 验证两组 Kernel 的布尔宏、数值宏、F12、独立变体选择和组合计数。Unity 6.7.1f1 和 2022.3.62f3 Metal 均逐个 Dispatch 两个 Kernel。关闭 `FEATURE_ON` 时读回 1 和 2，开启后读回 11 和 12。 |

[Compute Kernel 实机验证](../tests/unity-compute-variants/README.md)

## 0.27.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| Unity 与 URP 快速文档 | 扩充 30 个 Unity、Built-in、URP 和 SRP Core 符号。隔离 VS Code 验证悬停范围、官方文档链接、当前程序 include 的适用范围和同名自定义函数的优先级。 |
| CBUFFER 缩进 | VS Code 验证选项默认关闭和启用后只缩进缓冲区内部，单元测试覆盖嵌入式程序、选区与无效边界。Unity 6.7.1f1 编译 VS Code 保存的版本，并以材质的 `_Tint` 渲染出品红色像素。 |

[CBUFFER 实机验收](../tests/unity-cbuffer-format/README.md)

## 0.28.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| 分隔符诊断与拼写修复 | 隔离 VS Code 验证错误括号的精确范围、URP 拼写提示及单标识符修复，覆盖局部同名函数、其他管线和注释对照。Unity 6.7.1f1 和 2022.3.62f3 均编译了正确版本，并拒绝了括号错误与内置转换函数拼写错误的用例。 |

[实际编译诊断](../tests/unity-shader-diagnostics/README.md)

## 0.29.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| 平台类别与更多着色阶段 | 隔离 VS Code 验证 Desktop、Mobile、Metal、Geometry、Hull、Domain 及独立重置平台类别。Unity 6.7.1f1 和 2022.3.62f3 Metal 实际读回桌面、片元和 Metal 宏为 1，移动宏为 0。移动设备和新增图形着色阶段的原生编译待验收。 |
| 预处理格式化样式 | 隔离 VS Code 验证四种样式的精确缩进、续行保留、幂等性和选区边界。单元测试覆盖 CBUFFER 及条件分支作用域。 |

[平台宏实机验证](../tests/unity-variant-platform/README.md)

## 0.30.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| RenderDoc 工程源码关联 | 隔离 VS Code 与模拟回放验证匹配 Unity 工程源码、实际编辑器断点、调试期间文件改变后立即切回只读捕获源码，以及重新打开片元调试时对内容不一致的回退。单元测试覆盖符号链接逃逸、路径格式、截断片段和多工程歧义。Windows 原生捕获与回放仍待验收。 |

[RenderDoc 源码联测步骤](../tools/renderdoc/README.md)

## 0.31.0 验收进展

| 能力 | 复现方式和覆盖范围 |
| --- | --- |
| RenderDoc 事件筛选 | 隔离 VS Code 与模拟回放验证名称搜索、精确事件 ID、仅绘制事件、跨页匹配、祖先节点和清除筛选。筛选后回归本地源码断点和捕获文件校验。Windows 原生回放和按绑定 Shader 筛选仍待验收。 |

[RenderDoc 帧事件联测](../tools/renderdoc/README.md)

## 0.32.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| RenderDoc 绑定 Shader 筛选 | 隔离 VS Code 与模拟回放验证跨页名称和入口匹配、精确资源 ID、祖先节点、条件组合、阶段隔离及缓存复用。支持绘制、Compute 和 Mesh Dispatch，Windows 原生回放仍待验收。 |
| Allman 大括号格式化 | 隔离 VS Code 验证全文与选区格式化、CRLF、幂等性和 Tags 设置组合。Unity 6.7.1f1 导入了由 VS Code 保存的 Shader 并编译 `AllmanSmoke` Pass。当前处理行末附着的左大括号。 |

[RenderDoc 帧事件联测](../tools/renderdoc/README.md) · [Allman 宿主与 Unity 测试](../test/host/allman-format-run.cjs)

## 0.33.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 源码文档 | 隔离 VS Code 验证四种 Doxygen 注释、include 跳转和悬停、签名帮助中的参数及返回值、重载和同名 Pass 函数的文档隔离。选择变体后，悬停和签名帮助读取活动分支。Unity 2022.3.62f3 与 6.7.1f1 导入注释夹具并编译 A、B 两个 Pass。 |

[VS Code 文档联测](../tests/hlsl-documentation-host/run.cjs) · [Unity 编译验证](../tests/unity-hlsl-documentation/run.cjs)

## 0.34.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 结构体直接字段 | 隔离 VS Code 验证变量和参数的字段补全、完整字段替换、跨 include 的 F12 和悬停，同时覆盖共享代码块、局部变量遮蔽、Pass 隔离和变体切换。Unity 2022.3.62f3 与 6.7.1f1 编译 A、B 两个 Pass。链式表达式、数组元素、成员引用和重命名继续待验收。 |

[VS Code 结构体字段联测](../tests/hlsl-member-host/run.cjs) · [Unity 编译验证](../tests/unity-hlsl-member/run.cjs)

## 0.35.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 嵌套字段和数组元素 | 隔离 VS Code 验证链式字段、数组元素和结构体内数组字段的补全、悬停与跨 include 跳转。单元测试覆盖多维数组的精确下标数量、歧义接收器及未决中间字段。Unity 2022.3.62f3、6.7.1f1 与 7.0.0b2 编译 A、B 两个 Pass。函数返回值的成员、成员引用和重命名待验收。 |

[VS Code 结构体字段联测](../tests/hlsl-member-host/run.cjs) · [三个 Unity 版本的编译验证](../tests/unity-hlsl-member/README.md)

## 0.36.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 字段引用与重命名 | 隔离 VS Code 从共享 include 的声明和嵌套数组访问定位 8 处唯一绑定，跨两个 Shader、三个 Pass 应用并保存改名。夹具验证了字段冲突、注释、语义标签和其他结构体的同名字段。单元测试覆盖共享位置绑定不同字段或向量分量、续行注释、宏与不完整 include。Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 导入了 VS Code 写出的版本并编译了 `TintA`、`TintB` 和 `TintC`。隐式方法字段、宏生成字段和函数返回值成员继续待验收。 |

[VS Code 字段重构联测](../tests/hlsl-member-refactor/run.cjs) · [三个 Unity 版本的编译验证](../tests/unity-hlsl-member-refactor/README.md)

## 0.37.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 保存的 Unity 材质预览 | Unity 6.7.1f1 和 7.0.0b2 原生渲染并读回默认白、贴图绿、材质 Tint 黑、材质变体红。显式空关键字回到绿色，原材质文件校验一致。隔离 VS Code 验证使用 Unity 当前选中的材质。Unity 6.7 中对材质进行外部保存后，同一 Pass 自动读回绿、黑、绿，修改无关材质未触发渲染。覆盖保存到 `Assets/` 的材质与屏幕空间 Pass。场景、网格和相机预览继续待验收。 |

[Unity 原生及 VS Code 材质预览验证](../tests/unity-live-material-preview/README.md)

## 0.38.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| Unity 网格与相机预览 | 支持隔离预览相机、内置几何体、导入 Mesh 子资产和子网格、保存材质以及相机方位、仰角和视野。Unity 6.7.1f1 Built-in 与 Unity 7.0.0b2 内置 URP 17.7.0 实际渲染。中心像素、子网格与相机导致的图像差异、无效请求和输入文件校验均通过。隔离 VS Code 验证 Mesh 与 OBJ 导入资产、相机调整和材质预览。使用已保存场景对象及场景相机的全场景预览继续待验收。 |

[Unity 网格与相机预览验证](../tests/unity-mesh-preview/README.md)

## 0.39.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 保存的 Unity 场景与相机 | Unity 6.7.1f1 Built-in 与 Unity 7.0.0b2 内置 URP 17.7.0 通过 Metal 渲染。隔离 VS Code 从安装的 0.39.0 选择场景中两台相机，分别读回红、蓝中心像素。两套夹具确认当前打开场景的未保存标记、加载场景数量及输入文件校验一致，并拒绝过期哈希和无效相机。两个 Unity 版本均验证了对同一相机外部保存后的自动刷新，实际中心像素由红变蓝，恢复原文件后变回红。 |

覆盖保存到 `Assets/` 的场景和启用的相机。当前 Unity 场景中未保存的相机编辑、场景视图跟随、其他渲染管线，以及 Windows 原生 RenderDoc 帧分析和源码调试继续待验收。

[Unity 场景相机预览验证](../tests/unity-scene-preview/README.md)

## 0.40.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 函数返回值字段 | 隔离 VS Code 验证标量和向量参数重载、无参函数、嵌套字段、补全替换范围、悬停、F12 和跨 Pass 引用。从调用表达式发起重命名后，只修改共享 include 的字段声明、赋值以及 Shader 中的调用处。Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 均编译通过原始和重命名后的 `ReturnA`、`ReturnB`。单元测试覆盖参数个数、可见变量类型、宏、精度别名和条件编译歧义。 |

直接函数调用支持源文件和共享 include 中可解析的结构体返回值。限定名称、结构体隐式方法、宏生成字段和更复杂的表达式推导继续待验收。

本机的 Unity 2019.4.41f2 Editor 为 Intel 架构，启动时被 arm64 macOS 拒绝，该版本仍待实机编译。

[VS Code 与 Unity 编译复现](../tests/unity-hlsl-return-members/README.md)

## 0.41.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 结构体内联方法字段 | 隔离 VS Code 验证隐式字段补全、悬停、跳转和跨两个 Pass 的引用。参数和块级局部变量的同名用法跳转到各自的声明，字段重命名更新共八处，包含声明及绑定到它的访问。Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 分别编译原始 Shader 和 VS Code 保存的改名版本，两个 Pass 均通过。单元测试覆盖条件方法、同名全局变量、`for` 作用域、嵌套字段和名称捕获。 |

覆盖解析得到的内联实例方法。结构体外定义的方法、继承成员与宏生成的成员仍待验收。

[VS Code 与 Unity 编译复现](../tests/unity-hlsl-method-fields/README.md) · [HLSL 成员访问规范](https://hlsl-tc57.github.io/tc57/spec/8-Expr.html)

## 0.42.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 未读取局部变量与快速修复 | 隔离 VS Code 在 Shader、共享 include 和 Compute 中验证未读取提示、精确标记与安全删除。后续写入及含 `inout` 副作用的调用保留。Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 分别运行原始和修复后的夹具，Shader 中心像素均为 `[0, 255, 0, 255]`，Compute 读回均为 `1.0`。单元测试覆盖遮蔽、写入和读取、向量与矩阵维数常量以及 CRLF 区间。 |

当前检查函数和内联结构体方法内的局部变量，会跳过宏或条件编译可能改变绑定的函数。跨函数未使用声明、赋值流和其他复杂表达式修复仍待验收。

[VS Code 与 Unity 复现](../tests/unity-hlsl-unused-locals/README.md) · [Rider HLSL 编辑期检查](https://www.jetbrains.com/help/rider/Unreal_Engine__HLSL_Shaders.html)

## 0.43.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 冗余赋值与初始化 | VS Code 验证两条分支均覆盖初值时的提示、独立赋值的删除、刷新后的诊断范围，以及带 `inout` 副作用的表达式保留。单侧分支、提前返回、循环携带值、复合赋值和 swizzle 有各自的反例。Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 运行原始和修复后的夹具，`AssignmentA` 中心像素均为 `[0, 255, 0, 255]`，`CSMain` 两条分支的读回值均为 `[1.0, 0.5]`。 |

覆盖单个函数内可完整追踪的数值局部变量写入。跨函数副作用推导、`switch`、条件编译内的赋值流和 Windows 原生 RenderDoc 调试仍待验收。

[VS Code 与 Unity 复现](../tests/unity-hlsl-unused-assignments/README.md) · [Rider 冗余赋值检查](https://www.jetbrains.com/help/rider/RedundantAssignment.html)

## 0.44.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 变体上下文中的 HLSL 诊断 | 隔离 VS Code 在同一个共享 include 中切换 `First`、`Second` 和 `DIAG_ALT`，实时更新未读取变量及冗余赋值提示。测试还覆盖内嵌 ShaderLab 程序、Compute Kernel 切换、返回静态模式以及保留跨上下文可证明的快速修复。雾效与 Gamma 状态未知时保留可能路径。Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 均实测两个 Pass 的四种颜色及两个 Kernel 的读回 `[0.25, 0.75]`。切换编辑器上下文时，夹具文档版本和源文件一致。 |

已解析的 Shader 关键字、宏和 Kernel 参与检查。动态 include、未解析的依赖和未知分支使用静态诊断或保留不确定状态。跨函数赋值流和 Windows 原生 RenderDoc 仍待验收。

[VS Code 与 Unity 复现](../tests/unity-hlsl-variant-diagnostics/README.md) · [Unity 隐式快捷关键字](https://docs.unity3d.com/cn/2021.3/Manual/SL-MultipleProgramVariants.html) · [Unity 编译器内置宏](https://docs.unity.com/en-us/engine/6000.0/script-reference/unityengine/rendering/builtinshaderdefine)

## 0.45.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL `out` 和 `inout` 实参可写性 | 隔离 VS Code 精确标记字面量、算术表达式、只读实参、重复 swizzle 和 `sincos` 输出字面量。测试覆盖 Cg 隐式 Unity include、宏遮蔽、普通输入重载、可写 swizzle 和变体切换。Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 在标记调用处拒绝五个负例，合法 `OutputA` 读回 `[0, 255, 0, 255]`，`CSMain` 读回 `1.0`。 |

覆盖能够从源码或已选 Pass 上下文确定的直接函数调用。完整参数类型转换、结构体方法调用的重载解析以及 Windows 原生 RenderDoc 调试仍待验收。

[VS Code 与 Unity 复现](../tests/unity-hlsl-output-arguments/README.md) · [HLSL `sincos` 输出参数](https://learn.microsoft.com/en-us/windows/win32/direct3dhlsl/dx-graphics-hlsl-sincos)

## 0.46.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 向量与矩阵构造分量数 | VS Code 精确标记分量过多、过少和为空的构造器。测试覆盖标量和向量拼接、数组元素、swizzle、矩阵、嵌套构造和变体切换。Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 均拒绝四个分量数错误夹具和七个构造探针，并接受正例中的显式向量、矩阵转换。合法 Shader 中心像素均为 `[0, 255, 0, 255]`，Compute 读回均为 `1.0`。 |

实参大小和宏状态可确定时才报告分量错误。完整表达式类型推导、不同图形后端的转换规则和 Windows 原生 RenderDoc 调试仍待验收。

[VS Code 与 Unity 复现](../tests/unity-hlsl-constructor-components/README.md) · [HLSL 编译器错误参考](https://learn.microsoft.com/en-us/windows/win32/direct3dhlsl/hlsl-errors-and-warnings)

## 0.47.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 向量与矩阵分量访问 | VS Code 精确标记超出维数、混用命名、超过四个分量和不可写的重复选择。共享 include 内同一处 `.z` 在两个 Pass 和可切换关键字之间刷新。Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Metal 后端拒绝七个无效夹具。七项边界探针覆盖标量复制、单行矩阵、链式和带括号的写入。合法 Shader 中心像素均为 `[0, 255, 0, 255]`，Compute 读回均为 `1.0`。 |

检查按可确定的接收器类型和宏状态发出诊断。任意表达式的完整类型推导、其他图形后端和 Windows 原生 RenderDoc 调试仍待验收。

[VS Code 与 Unity 复现](../tests/unity-hlsl-swizzles/README.md) · [Microsoft HLSL 分量运算](https://learn.microsoft.com/windows/win32/direct3dhlsl/dx-graphics-hlsl-per-component-math)

## 0.48.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 内联局部变量 | 隔离 VS Code 在嵌入的 Shader 程序、共享 include 和 Compute 源文件中提供内联操作。宿主验证从声明和使用处发起重构、替换同一作用域内的所有读取，以及其他作用域同名变量的隔离。替换保留数值类型转换，`uint lane = 1.75` 内联后仍匹配 `Choose(uint)`。 |
| Unity 实机 | 原始夹具与 VS Code 保存的重构版本均在 Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 Metal 上编译运行。Shader 中心像素均为 `[0, 255, 0, 255]`，Compute 读回均为 `1.0`。 |

覆盖单声明的数值局部变量、稳定的局部依赖和可验证的只读使用。任意函数调用初始化、全局依赖、提取变量、修改函数签名和 Windows 原生 RenderDoc 调试仍待验收。

[VS Code 与 Unity 复现](../tests/unity-hlsl-inline-local/README.md) · [Rider HLSL 重构](https://www.jetbrains.com/help/rider/Unreal_Engine__HLSL_Shaders.html)

## 0.49.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 提取局部变量 | 隔离 VS Code 在嵌入 Shader、共享 include 和 Compute 中验证完整表达式选择、类型和变量名生成、单处提取与同块批量提取。测试覆盖惰性分支、写入位置、输出参数、变量遮蔽、代码块边界和行号保护。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 在 Metal 上运行原始和 VS Code 保存的夹具。两个算式共用新 `const float`，显式转换提取为 `const uint` 后仍调用 `Choose(uint)`。两个版本均读回 Shader 中心像素 `[0, 255, 0, 255]` 与 Compute 值 `1.0`。 |

批量提取覆盖同一代码块内可证明等值的读取。跨控制流复用、更多表达式的类型推导、修改函数签名及 Windows 原生 RenderDoc 调试仍待验收。

[VS Code 与 Unity 复现](../tests/unity-hlsl-extract-local/README.md) · [Rider 提取变量](https://www.jetbrains.com/help/rider/Refactorings__Introduce_Variable.html)

## 0.50.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 参数重排 | 隔离 VS Code 从原型、定义或调用实参发起重排。一次编辑同步跨 include 的声明、定义、Shader 和 Compute 调用，注释随参数移动。相邻重载及其调用逐字节保持原样，反向重排恢复原始文件。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 在 Metal 上运行原始及 VS Code 保存的重排文件。Shader 中心像素均为 `[0, 255, 0, 255]`，Compute 读回均为 `1.0`。 |

覆盖能够验证绑定与求值顺序的相邻输入参数重排。新增或移除参数、改变参数或返回类型、默认值和输出参数，以及 Windows 原生 RenderDoc 调试仍待验收。

[VS Code 与 Unity 复现](../tests/unity-hlsl-change-signature/README.md) · [Rider 修改签名](https://www.jetbrains.com/help/rider/Refactorings__Change_Signature.html)

## 0.51.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 移除未使用的输入参数 | 隔离 VS Code 从原型、定义和显式实参发起同一次跨文件编辑。仅在原型声明的默认值参与调用绑定，省略该实参的 Compute 调用与相邻重载逐字节保持原样。另验证移除唯一参数、参数引用识别、副作用拒绝、出口保护及重载冲突拒绝。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 在 Metal 上运行原始及 VS Code 保存的夹具。Shader 中心像素均为 `[0, 255, 0, 255]`，Compute 读回均为 `1.0`。 |

覆盖可证明未引用且对应实参无副作用的输入参数。新增参数、改变参数或返回类型、需要保留副作用的移除，以及 Windows 原生 RenderDoc 帧分析与源码调试仍待验收。

[VS Code 与 Unity 复现](../tests/unity-hlsl-remove-parameter/README.md) · [Rider 修改签名](https://www.jetbrains.com/help/rider/Refactorings__Change_Signature.html)

## 0.52.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 从 HLSL 调用新增参数 | 隔离 VS Code 从额外实参推导数值参数类型，实参原文保留。必填参数的单次编辑更新原型、定义和其他调用；可选参数在原型写入默认值，已有省略调用逐字节保持原样。测试覆盖同文件位置转换、类型零值、已有重载与宏冲突。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 在 Metal 上运行原始和 VS Code 保存的两种新增参数夹具。邻近重载保持原样，Shader 中心像素均为 `[0, 255, 0, 255]`，Compute 读回均为 `1.0`。 |

覆盖从一个额外实参出发、能验证绑定且可推导数值类型的签名变更。自定义其他调用的参数值、改变参数或返回类型，以及 Windows 原生 RenderDoc 帧分析和源码调试仍待验收。

[VS Code 与 Unity 复现](../tests/unity-hlsl-add-parameter/README.md) · [Rider 修改签名](https://www.jetbrains.com/help/rider/Refactorings__Change_Signature.html)

## 0.53.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 逐调用配置实参 | VS Code 重构菜单按文件和行号列出其他绑定调用。宿主测试通过注册命令为同文件 Shader 和跨文件 Compute 调用分别设置不同表达式，检查原型、定义和每个实参的精确内容。测试确认无效表达式或过期操作均会拒绝整次编辑，也覆盖原有实参可能写入局部变量的情况。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 在 Metal 上运行原始及 VS Code 保存的四个文件。两组文件的 Shader 中心像素均为 `[0, 255, 0, 255]`，Compute 均读回 `1.0`。 |

逐调用配置覆盖新增必填数值参数。补充值支持可判定类型和作用域的无副作用数值表达式。已声明参数和返回类型的迁移、对更多表达式的支持，以及 Windows 原生 RenderDoc 帧分析和源码调试仍待验收。

[VS Code 与 Unity 复现](../tests/unity-hlsl-configure-arguments/README.md) · [Rider 修改签名](https://www.jetbrains.com/help/rider/Refactorings__Change_Signature.html)

## 0.54.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 输入参数类型迁移 | 从原型、定义或实参发起的重构生成同一组跨文件编辑。扩展更新同形的 `int`、`uint` 和 `float` 形参，为可确定绑定的调用插入显式转换，并为原有函数体保留原类型局部变量。宿主和单元测试覆盖相邻重载、形状、参数作用域、宏和冲突签名。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 在 Metal 上运行包含整数除法和相邻 `float2` 重载的原版与 VS Code 保存版本。两组文件的 Shader 均读回 `[0, 255, 0, 255]`，Compute 均读回 `1.0`。 |

数值大小和精度依照实际类型转换。带默认值的目标参数、输出参数、返回类型迁移，以及 Windows 原生 RenderDoc 帧分析和源码调试仍待验收。

[VS Code 与 Unity 复现](../tests/unity-hlsl-parameter-type/README.md) · [Rider 修改签名](https://www.jetbrains.com/help/rider/Refactorings__Change_Signature.html)

## 0.55.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL 返回类型迁移 | 隔离 VS Code 从类型标记、原型、定义及作为另一个调用实参的函数名发起相同的四文件编辑。迁移同时更新原型、定义及多条返回语句，调用结果带原类型转换，保持下游重载绑定和向量访问的类型。单测覆盖嵌套调用、索引、swizzle、注释和保守拒绝。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 在 Metal 上运行原版及 VS Code 保存版本。两组均运行两个返回分支和不同的下游重载，Shader 读回 `[0, 255, 0, 255]`，Compute 读回 `1.0`。 |

支持可验证的同形 `int`、`uint` 和 `float` 返回值。转换可能改变数值精度或取值。多种结构体类型、跨形状变换、带宏的签名和 Windows 原生 RenderDoc 帧分析及源码调试仍待验收。

[VS Code 与 Unity 复现](../tests/unity-hlsl-return-type/README.md) · [Rider 修改签名](https://www.jetbrains.com/help/rider/Refactorings__Change_Signature.html)

## 0.56.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 图像效果模板 | 隔离 VS Code 通过新建 Shader 命令将 Built-in 和 URP 模板分别打开为未保存的 ShaderLab 文档。宿主检查 Pass、屏幕颜色输入和默认强度，导出的文件与发布包生成的模板逐字节一致。 |
| Built-in 像素回读 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 在 Metal 上通过 `Graphics.Blit` 运行 VS Code 导出的模板。默认强度保留红绿原色，满强度分别读回 `[54, 54, 54, 64]` 和 `[182, 182, 182, 191]`。 |
| URP 像素回读 | Unity 6.7.1f1 和 7.0.0b2 在 Metal、URP 17.7.0 下通过 SRP Blitter 验证 `_BlitTexture` 在强度 0、0.5、1 时的 RGB 与 Alpha。 |

Unity 2022.3 的本机 Package Manager 无法在当前 Apple Silicon 环境启动。使用 `-noUpm` 的探针也无法解析 URP 和 SRP Core 包，URP 14.0.12 仍待实机验收。相机 Renderer Feature 的实际挂载、其他图形后端和 Windows 原生 RenderDoc 继续列为待验收项。

[Built-in 复现](../tests/unity-image-effect-builtin/README.md) · [URP 复现](../tests/unity-urp-fullscreen/README.md) · [Rider Unity Shader 模板](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html)

## 0.57.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 失活分支内的变体入口 | 隔离 VS Code 在 ShaderLab、共享 HLSL 和 Compute 中验证提示位置、点击后切换正确的 Pass、更新 #if/#else 提示、静态模式，以及过期提示拒绝。同一文件内的共享块可为同一指令显示不同 Pass 的入口。外部 include 多次引入且宏状态冲突时，只有各次均失活的分支有提示。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 在 Metal 上运行 VS Code 导出的同一 Shader 和 include。LensA 在关键字关闭与开启时分别读回蓝色与黄色，LensB 分别读回品红色与青色。 |

关键字在声明及引用处的直接切换、同组冲突的状态展示，以及 Windows 原生 RenderDoc 帧分析和源码调试仍待验收。

[VS Code 与 Unity 复现](../tests/unity-variant-branch-lens/README.md) · [Rider 失活分支提示](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html)

## 0.58.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 源码关键字开关与抑制状态 | 隔离 VS Code 从 pragma 和条件宏引用发起动作，同组可保留多个显式选择。两个声明顺序相反的 Pass 分别验证优先项、被抑制项恢复或直接启用、清空回默认、独立配置、过期动作及注释排除。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Built-in、Metal 环境运行宿主导出的同一 Shader。双启用时，两个材质关键字均保持启用，两个 Pass 分别按各自的 pragma 首项渲染。反转启用顺序后结果一致。 |
| 冲突材质联动 | Unity 6.7.1f1 的真实材质通过可选 Editor 桥返回两个已启用的关键字。VS Code 导入后按 pragma 顺序跳转到活动定义，并在关闭优先项后跳转到恢复的分支。Shader 和材质字节均保持一致。 |

该冲突实验覆盖 Built-in 的本地 `multi_compile` 组和 Metal Editor。其他组组合、运行时剥离、编译阶段限定关键字以及 Windows 原生 RenderDoc 调试继续验收。

[VS Code 与 Unity 复现](../tests/unity-variant-keyword-conflicts/README.md) · [Rider 关键字状态](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html) · [Unity 同组关键字规则](https://docs.unity.com/en-us/engine/6000.7/manual/materials-and-shaders/shaders/writing-custom/shader-writing/sl-multiple-program-variants/declare)

## 0.59.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 阶段限定关键字 | VS Code 切换 Metal 顶点与片元时，预览只定义当前阶段的关键字。宿主按官方规则检查 Vulkan、OpenGL Core、GLES 3，切回自动 API 后验证不确定分支仍可见。单测覆盖 Metal 阶段合并、D3D11、同名组和较早 Unity 的降级处理。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 在 Built-in、Metal 上运行 VS Code 导出的 Shader。无关键字、仅顶点、仅片元、两者同时启用时，读回分别为 `[0,0,0,0]`、`[255,0,0,0]`、`[0,0,255,0]`、`[255,0,255,0]`。 |

原生覆盖限定在 Metal 的顶点和片元阶段。Metal 曲面细分、其他图形后端、Unity 2019 的原生编译和 Windows 原生 RenderDoc 调试仍待验收。

[VS Code 与 Unity 复现](../tests/unity-variant-stage-keywords/README.md) · [Unity 阶段限定关键字](https://docs.unity3d.com/cn/2022.3/Manual/SL-MultipleProgramVariants.html)

## 0.60.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 工程级关键字重置 | 隔离 VS Code 从共享 include 重置所属工程的五个配置，包括已经关闭的 Shader Pass、两个 Compute Kernel、显式关闭和受抑制项。重复调用返回零。测试验证 Pass、Kernel、静态模式和图形目标保持，父目录下另一 Unity 工程的同名配置独立。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 在 Metal 上验证两组 Shader Pass 像素，以及按默认和启用关键字 Dispatch 的 Compute 读回值 `17/117` 和 `29/129`。宿主导出的 Shader、include 和 Compute 文件字节与原始夹具一致。 |

[VS Code 与 Unity 复现](../tests/unity-variant-project-reset/README.md) · [Rider 变体重置](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html)

## 0.61.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 自定义 include 搜索路径 | 隔离 VS Code 双工程工作区验证路径和函数 F12、文件夹及文件补全、相对与绝对搜索目录、动态重排、缺失路径提示、源码相对路径优先，以及两工程的设置隔离。显式 Assets、Packages 和父目录引用遵循各自原有的解析规则。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 在 Metal 上运行与 VSIX 宿主导出字节一致的 Shader。临时项目给 Unity 导入器提供品红色备用头文件，三个版本均从直接 Assets 路径读回绿色 `[0, 255, 0, 255]`。VS Code 自定义路径的另一分支通过编辑器的 Vulkan 预览上下文验证。 |

[VS Code 与 Unity 复现](../tests/unity-custom-include-paths/README.md) · [ShaderLab Kit 自定义路径](https://marketplace.visualstudio.com/items?itemName=rgx-studio.shaderlab-kit)

## 0.62.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| HLSL include guard 缩进 | 隔离 VS Code 验证四种 include 扩展名、工作区设置、文档与选区格式化、重复格式化、嵌套预处理及 CBUFFER。默认值保留原有缩进。其他预处理样式、Compute 文件和仅包裹部分文件的条件按原有规则格式化。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Metal 后端分别重复引入并编译宿主导出的原始头文件与格式化头文件。两版在 `USE_ALT` 关闭时均读回品红色，开启时均读回绿色。 |

[VS Code 与 Unity 复现](../tests/unity-include-guard-format/README.md) · [ShaderLab Kit 格式化设置](https://marketplace.visualstudio.com/items?itemName=rgx-studio.shaderlab-kit)

## 0.63.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 变体语法诊断 | 隔离 VS Code 验证 ShaderLab 嵌入程序、共享块、外部 include 和 Compute Kernel 的括号及缺失 include 警告随选定变体刷新。共享块在至少一个相关 Program 仍可能使用缺失 include 时保留提示。单元测试覆盖重复引入、未知分支、过期源码、CRLF 及由宏和片段提供的配对。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Metal 编译器在默认分支下均渲染绿色 `[0,255,0,255]`，通过独立夹具激活错误分支后均报告第 18 行语法错误。 |

[VS Code 与 Unity 复现](../tests/unity-variant-syntax-diagnostics/README.md) · [Rider 变体检查](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html)

## 0.64.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| Surface 和图形阶段入口 | 隔离 VS Code 验证 Surface 主函数和修饰回调的跨 include 导航、函数补全与精确诊断。光照模型、透明度选项和渲染路径参数没有被当作函数。验证 geometry、hull、domain 入口的 Pass 隔离和缺失提示。单测覆盖 CRLF 续行及静态检查的预处理边界。 |
| Unity 实机 | Unity 2022.3.62f3 和 6.7.1f1 在 Built-in、Metal 中分别生成四个 Surface Pass，首个 Pass 编译通过，并逐一报告三个拼错的函数名。Unity 7.0.0b2 在正确源码的 pragma 行报告 Surface Shader 已移除。geometry、hull、domain 本轮覆盖编辑器行为。 |

[VS Code 与 Unity 复现](../tests/unity-shader-pragma-entries/README.md) · [Unity 入口指令](https://docs.unity3d.com/cn/2022.3/Manual/SL-PragmaDirectives.html) · [Unity Surface Shader 回调](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-SurfaceShaders.html)

## 0.65.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 变体入口诊断 | 隔离 VS Code 验证按移动或桌面预览切换嵌入式入口、跨 Pass 的共享入口投票、外部头文件的 pragma 来源和 Compute Kernel 宏。缺失提示指向入口名称。自动模式保留不确定分支，宏可能生成入口或依赖未解析时不新增诊断。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 在 Metal 上通过 `#include_with_pragmas` 获得有效片元入口并渲染绿色，有效 Compute Kernel 读回 `17`。错误版本报告缺失的顶点、片元入口和 Kernel 名称。普通项目 include 在 2022.3.62f3 读取片元 pragma，在 6.7.1f1 和 7.0.0b2 忽略。 |

[VS Code 与 Unity 复现](../tests/unity-variant-pragma-entries/README.md) · [Unity pragma 规则](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-PragmaDirectives.html)

## 0.66.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 变体内置函数参数检查 | 隔离 VS Code 验证同一多行调用中由预处理条件控制的实参随平台、共享 include 的 Pass 和 Compute Kernel 刷新。同一共享调用可在一个确定有误的 Pass 中被报告，多个 Pass 的相同诊断合并。测试覆盖用户重载、参数宏、未知分支和重复引入。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Metal 编译器运行有效分支，Shader 读回绿色，Compute 读回 `1.0`。错误分支分别在共享头文件第 8 行和第 15 行报告 `lerp` 和 `clamp` 参数数量不匹配。 |

[VS Code 与 Unity 复现](../tests/unity-variant-intrinsic-arity/README.md) · [Rider 变体检查](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html)

## 0.67.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 工作区符号搜索与文档大纲 | 隔离 VS Code 在打开任何 Shader 文件之前，从父工作区搜索两个 Unity 工程中的已关闭文件。覆盖 Shader、Pass、属性、函数、结构体及成员、Compute Kernel 的声明定位，验证同名 Pass 上下文、大纲父子层级、未保存编辑与文件增删。搜索索引会纳入项目已解析的 Packages，非工程目录和无关 Library 文件不参与搜索。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 在 Built-in、Metal 中识别 Color 属性 `_NavigationTint`，默认渲染红色，材质赋值后渲染绿色。使用共享 HLSL 结构体、字段和方法的 Compute Kernel 写出 `23`。 |

[VS Code 与 Unity 复现](../tests/unity-shader-symbol-navigation/README.md) · [Rider 符号搜索](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html)

## 0.68.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 编译 pragma 参数补全与文档 | 隔离 VS Code 验证 ShaderLab 和 Compute 的着色器模型、GPU 特性、渲染 API 与当前 Pass 的条件关键字补全。覆盖完整参数替换、重复值、续行、注释及悬停说明。单元测试验证 Unity 2019/2022 和 Unity 6/7 文档列出的参数差异。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 在 Metal 中分别读到关键字关闭时 `SHADER_TARGET=30`、开启时 `45`，像素由蓝变绿。排除 GLES3 的 Pass 在 Metal 下读回红色。Compute 写出 `23`，三个版本均提示其显式 `require compute` 冗余。 |

[VS Code 与 Unity 复现](../tests/unity-compiler-pragma-completion/README.md) · [Unity 编译目标](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-ShaderCompileTargets.html) · [Unity 图形 API 参数](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-ShaderCompilationAPIs.html)

## 0.69.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| SHADER_TARGET 变体预览 | 隔离 VS Code 验证关键字与局部宏启用目标时的精确宏悬停、补全和 F12。共享 include 继承已选 Pass，普通与 pragma-aware include 按 Unity 版本处理。未知条件可能改变编译目标时保留分支，Compute 保留由源码显式定义的宏。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Metal 顶点片元测试中，`target 4.0` 读回 `35`，`target 4.6` 和 `5.0` 读回 `45`。选择可提升目标的关键字会改变宏值。Compute 的未定义分支成功写出 `0`。几何、曲面细分、生成的 Surface Shader 程序和其他图形后端的数值仍待验收。 |

[VS Code 与 Unity 复现](../tests/unity-shader-target-preview/README.md) · [Unity 内置宏](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-BuiltinMacros.html)

## 0.70.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 渲染器限制预览 | 隔离 VS Code 验证 Metal 与 Vulkan 切换后的 Pass 排除提示、自动图形 API 恢复、Pass 隔离、静态 F12 及头文件转发。单元测试验证跨共享块、程序和 include 的顺序，未知条件保留不确定状态。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Built-in Metal 测试验证 16 种配置。编译器按源码顺序处理覆盖与排除。排除 Metal 的 Pass 不可用且无编译错误。普通项目 include 的渲染器指令在 2022.3.62f3 生效，在 6.7.1f1 和 7.0.0b2 忽略。 |

[VS Code 与 Unity 复现](../tests/unity-renderer-pragma-preview/README.md) · [Unity 图形 API 参数](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-ShaderCompilationAPIs.html)

## 0.71.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 定参函数式宏变体预览 | 独立 VS Code 宿主验证零参数、嵌套调用、宏别名、Shader 关键字、共享 include 的 Pass 上下文、Compute Kernel 和图形 API。验证精确 F12 和分支灰显，保留无法确定的分支以及源文件偏移。单元测试覆盖 CRLF 续行、操作符优先级和 include 宏传播。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Built-in Metal 测试中，关键字关闭和开启分别读回 RGBA `11,255,0,255` 与 `31,255,0,255`，两个 Compute Kernel 分别写出 `11` 和 `31`。在条件中单独写函数式宏名称会选中 false 分支。 |

[VS Code 与 Unity 复现](../tests/unity-function-macro-preview/README.md) · [Rider 变体检查](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html) · [HLSL 宏定义](https://learn.microsoft.com/en-us/windows/win32/direct3dhlsl/dx-graphics-hlsl-appendix-pre-define)

## 0.72.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 定参函数式宏的 `##` | 隔离 VS Code 验证直接及嵌套拼接、关键字和 API 切换、共享 include 的 Pass 上下文、F12 和分支灰显。单元测试覆盖拼接后重新解析宏名、多标记和空实参、CRLF 及未知或无效操作数。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Built-in Metal 编译结果一致。直接拼接和两层包装均先展开实参，在图形 Pass 中分别验证左右操作数、拼接后调用函数式宏、空参数和多标记操作数。按 Kernel 传入两种宏值时，GPU 分别写出 `11` 和 `22`。 |

普通宏路径和字符串化 include 已做 Unity 编译探测，VS Code 的路径解析和导航待验收。

[VS Code 与 Unity 复现](../tests/unity-macro-operators/README.md) · [HLSL 函数式宏参考](https://learn.microsoft.com/en-us/windows/win32/direct3dhlsl/dx-graphics-hlsl-appendix-pre-define-2)

## 0.73.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 宏生成的普通 include | 隔离 VS Code 验证关键字与 Compute Kernel 切换、活动头文件和函数的精确 F12、源码补全及字面路径回归。直接字符串化保留实参拼写，包装宏可先展开别名。未知 API 决定的路径保持未解析。单元测试覆盖嵌套 include、CRLF 续行、含空格路径和原始源码位置。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Built-in Metal 测试均通过。带空格路径的字面 include 和字符串化 include 均读回绿色。直接与包装字符串化选中不同头文件，两个 Compute Kernel 分别读回 `17` 和 `29`。 |

宏参数形式的 `#include_with_pragmas`、计算出的尖括号路径以及从这类头文件反向发现所属 Pass 仍待验收。

[VS Code 与 Unity 复现](../tests/unity-macro-operators/README.md) · [HLSL 函数式宏参考](https://learn.microsoft.com/en-us/windows/win32/direct3dhlsl/dx-graphics-hlsl-appendix-pre-define-2)

## 0.74.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 宏生成的 pragma include | 隔离 VS Code 按 Unity 2022.3、6.7 和 7 Beta 工程版本验证继承宏、嵌套字符串化、关键字选择、F12、`SHADER_TARGET` 和 Pass 隔离。单元测试覆盖普通头文件提供的宏、连续行位置、渲染器和目标顺序，以及条件导致的未知路径。 |
| Unity 实机 | 三个 Editor 的 Built-in Metal 均验证了八种配置。带引号的对象宏和字符串化宏都转发 `target 4.5` 和 `multi_compile_local`。宏生成的尖括号路径可以导入 HLSL。普通头文件中的两条 pragma 在 2022.3.62f3 生效，在 6.7.1f1 与 7.0.0b2 的本组用例中被忽略。 |

变体目录只登记可确定的 pragma 来源。前置 include 无法解析或宏路径依赖未知条件时，目录会保留不完整状态。从宏引入的头文件反向发现所属 Pass 继续验收。

[VS Code 与 Unity 复现](../tests/unity-macro-pragma-include/README.md) · [Unity Include 指令](https://docs.unity3d.com/6000.0/Documentation/Manual/shader-include-directives.html)

## 0.75.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 宏 include 的 ShaderLab Pass 反查 | 隔离 VS Code 按 Unity 2022.3、6.7 和 7 Beta 工程版本验证两个通过宏引用共享 HLSL 的 Pass、一个字面路径 Pass，以及无关 Pass 的排除。关闭关键字时可发现仅在开启时使用头文件的 Pass。选中 Pass 并设置关键字后，F12 指向该上下文中的活动定义。单元测试覆盖传递引用、同组互斥和两组关键字同时开启。 |
| Unity 实机 | 三个 Editor 的 Built-in Metal 均验证对象宏 Pass 读回 `17`，字符串化宏 Pass 的回退分支读回 `5`，启用关键字后同一共享头文件读回 `29`。独立 Pass 始终读回 `11`。 |

反查沿用当前 Pass 的编译目标，每个 Pass 最多尝试 64 组选择。Compute Kernel 的共享头文件反查待验收。

[VS Code 与 Unity 复现](../tests/unity-computed-pass-owner/README.md)

## 0.76.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| Compute Kernel 的共享 include 上下文 | 隔离 VS Code 验证同一头文件可选择 ShaderLab Pass 和两个 Compute Kernel，解析受 Kernel 条件控制的字面和宏路径，排除使用备用头文件的内核。切换后 F12 指向活动定义，头文件和 `.compute` 编辑器各自保有选择。单元测试覆盖多个 Kernel 的宏、互斥路径、条件声明和重复内核名。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Metal Dispatch 均读回 `17`、`29`、`5`。前两个 Kernel 用不同宏写法引入同一头文件并使用各自的局部宏，第三个 Kernel 使用备用头文件。 |

[VS Code 与 Unity 复现](../tests/unity-compute-include-owner/README.md)

## 0.77.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| C# `Shader.Find` 的字面字符串拼接 | 无其他 C# 或 Unity 扩展的 VS Code 宿主从同一调用的两个片段精确跳转，按调用列出引用，并根据其他片段补全当前字符串。跨语言重命名同时修改 Shader 声明和两个 C# 调用的片段，保留注释、括号和引号。单元测试验证命名参数、混合引号、Unicode 偏移和动态反例。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 验证命名参数和字符串拼接，并编译由 VS Code 重命名保存的 Shader 和 C#。两次调用都通过真实 `Shader.Find` 返回重命名后的 Shader 资产。 |

C# 常量标识符、插值表达式和完整符号绑定仍待验收。

[VS Code 与 Unity 复现](../tests/unity-csharp-concat-shader-find/README.md) · [C# 字符串拼接](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/operators/addition-operator)

## 0.78.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 全局变量、结构体、typedef 和宏 | 隔离 VS Code 验证跨 include 补全、精确 F12 和引用。重命名同一共享全局变量、类型或宏会更新 Shader 与 Compute 消费者，并保留同名局部变量、独立 Pass、字段和注释。单测覆盖 CRLF、宏重新定义与 `#undef`、条件 include、不同 Pass 对同一位置的不同绑定。 |
| 未解析符号诊断 | 使用与导航相同的绑定结果，验证可判定的简单表达式中警告范围精确定位到缺失的操作数，已绑定的值保持正常。三个 Unity Metal Editor 对同一缺失标识符均报告编译错误。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Metal Editor 均编译了 VS Code 实际保存的改名版本。共享 Pass 和独立 Pass 分别读回 `RGBA(17,255,0,255)` 和 `RGBA(5,255,0,255)`，Compute 读回 `29`。 |

宏替换列表的动态绑定、有歧义的跨 Pass 使用，以及可能改变序列化数据的材质属性维持保守重构。命名空间、枚举、通用类型诊断和更广的 HLSL 语义仍待验收。

[VS Code 与 Unity 复现](../tests/unity-hlsl-symbol-binding/README.md) · [Omni Pro 对标清单](omni-pro-parity.md)

## 0.79.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 宏替换列表绑定 | 隔离 VS Code 验证在共享头文件的替换列表中 F12、引用和跨文件重命名，以及对象式别名和多层函数宏转发。测试覆盖调用间重定义、取消定义、某个 Pass 未调用、字符串化和标记拼接。仅在调用均可绑定同一声明时更新替换列表。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Metal Editor 均编译 VS Code 保存的重命名版本。两个 Shader Pass 的红色通道与两个 Compute Kernel 分别读回 `17` 和 `29`，与原始夹具一致。 |

扩展目前优先处理可直接追踪的宏替换列表。依赖参数生成的标记，以及命名空间、枚举和通用类型诊断仍待验收。

[VS Code 与 Unity 复现](../tests/unity-macro-replacement-symbols/README.md)

## 0.80.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 源码文档注释 | 隔离 VS Code 插入触发字符形成 `///` 和 `//*`，验证光标落点、函数参数及返回值、全局变量和结构体字段。行末内联注释保留正常键入行为。XML 和 Doxygen 函数文档覆盖跨 include 悬停和签名提示。ShaderLab 属性与普通 HLSL 函数宏覆盖注释生成和悬停。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Metal Editor 编译 VS Code 保存的头文件，均读回 `RGBA(64,255,0,255)`。 |
| 命名空间与枚举实机基线 | 这三版 Metal Editor 接受夹具中的命名空间限定类型、变量和函数，以及对限定结构体的 `typedef`。同一夹具的普通 `enum`、`enum class`、`enum struct`、命名空间别名和 C++ `using` 型别别名分别触发编译错误。编辑器的命名空间绑定仍待实现。 |

[文档注释复现](../tests/unity-hlsl-doc-generation/README.md) · [命名类型实机夹具](../tests/unity-hlsl-named-types/README.md)

## 0.81.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 命名空间绑定 | 隔离 VS Code 验证变量、结构体的限定 F12、引用、命名空间范围内的补全及重命名。夹具含多个命名空间下的同名变量和类型、嵌套命名空间、重开的命名空间和同名局部变量。单测另覆盖 `typedef`、全局限定符、在命名空间内包含头文件、未知预处理分支与宏替换的保护。 |
| 静态诊断 | 单测验证命名空间内使用同一绑定识别简单表达式中未解析的操作数，定位到缺失的标识符。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Metal Editor 重新编译了 VS Code 实际保存的全局变量和结构体改名。Shader 读回 `RGBA(56,255,0,255)`，Compute 读回 `59`，均与基线相同。 |

命名空间名称本身的重构、限定函数重载和枚举仍待验收。

[VS Code 与 Unity 复现](../tests/unity-hlsl-namespace-binding/README.md)

## 0.82.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| Live Testing 注释 | 独立行使用 `//! DEBUG;STEP:2`，裸名字作为值 `1`。同一程序内后写入的值优先，Pass 内设置覆盖共享程序块。独立头文件使用本文件标记，选择拥有者后按该 Pass 或 Kernel 预览。支持标识符别名、整数表达式及用于 include 的字符串。编译器宏和 Kernel 参数继续由各自的上下文控制。 |
| VS Code 宿主 | 不经手动关键字设置即可预览，覆盖两个不同的 Pass、两个 Compute Kernel 与共享头文件。验证失活标记、补全、F12 和未保存的注释编辑。普通 Doxygen 注释和未知的 Unity 编译器条件有反例测试。 |
| Unity 实机 | 在 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Metal Editor 中原样编译，两个 Pass 的红色通道分别为 `7`、`11`，两个 Kernel 分别读回 `37`、`47`，即实际编译仍按注释处理。对临时副本插入等效 `#define` 后，依次读回 `23`、`17`、`53`、`63`，与 VS Code 预览所选分支一致。 |

[VS Code 与 Unity 复现](../tests/unity-live-comment-macros/README.md) · [Omni Live Testing 公开语法](https://github.com/OmniShader/ISSUES/blob/main/CHANGELOG_VSCODE_UNITY.md#112)

## 0.83.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 静态诊断 | 隔离 VS Code 使用 Unity 同源夹具，验证了 `float2` 初始化或赋值给 `float4`、`float2x3 + float3x2`、向量或矩阵直接作为 `if`、`while` 条件的精确诊断范围。端到端验证未保存的 Live Testing 宏改动能更新诊断，未知条件保留不确定性。 |
| 合法对照 | 三版 Unity Metal 和 VS Code 宿主覆盖标量广播、向量截断、不同长度向量加法、行列尺寸可截断的矩阵加法、`any`/`all` 后的标量条件以及兼容形状的逐分量三元表达式。 |
| Unity 实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 对 20 份独立 Shader 得出一致结果，13 份成功渲染绿色像素，7 份给出对应编译错误。Unity 2019.4.41f2 在当前 Mac 启动时报告 CPU 架构错误，尚无该版编译证据。 |

[VS Code 与 Unity 复现](../tests/unity-hlsl-expression-types/README.md)

## 0.84.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 源码重载签名 | 隔离 VS Code 验证跨 include 的 `float2`、`float`、`uint` 同参数数量重载，包含 Shader 与 Compute 中的实参选择、省略默认尾参、输入到逗号处的未完成调用和参数文档。自动图形 API 下若 Unity 的旧 GLES 宏可能改变 `uint` 类型，则保留候选，选择 Metal 后按精确类型提示。 |
| Unity 实机 | 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Metal Editor 复编译同源夹具，并验证精确重载与省略或显式传入默认位置实参的 GPU 读回。两个 Shader Pass 依次读回 `RGBA(17,29,43,51)` 和 `RGBA(125,225,150,255)`，Compute 对应值为 `17,29,43,51,125,225,150`。 |

限定函数重载、隐式转换排序和编译器级的重载歧义诊断仍待验收。

[VS Code 与 Unity 复现](../tests/unity-hlsl-overload-signature/README.md)

## 0.85.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 限定函数 | 隔离 VS Code 验证同名跨命名空间、嵌套和重开命名空间中的签名、F12、跨文件引用及精准重命名。单测覆盖相对和全局限定名、默认参数、原型以及宏限定名导致的不确定性。 |
| 隐式转换 | 三版 Unity Metal 的同源夹具验证精确类型、若干同形状数值转换、广播和截断之间的优先级。各实参分别偏好不同候选时保留歧义，阻止有影响的重命名。 |
| 改名实机 | Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 接受 VS Code 实际改名结果，只移动 `First::Shade(float)` 的声明和调用。Shader 两个 Pass 分别读回 `RGBA(17,29,43,53)`、`RGBA(71,61,125,29)`，Compute 读回 `17,29,43,53,71,61,125,29`。 |
| VS Code 测试启动 | macOS 的共享宿主测试启动器使用 Launch Services 打开独立实例，并校验测试确已执行完成。主宿主套件和 BuiltinExample 只读测试复用该路径。 |

未完成的限定调用、编译器宏决定的参数类型和更多转换组合继续专项验证。

[VS Code 与 Unity 复现](../tests/unity-hlsl-qualified-overloads/README.md)

## 0.86.0 验收进展

| 已验收 | 复现方式和覆盖范围 |
| --- | --- |
| 未完成限定调用 | 隔离 VS Code 在 Shader 和 Compute 中分别删除第二个实参及右括号，验证高亮第二个参数、只列当前命名空间候选、识别 `float2` 和 `float` 局部实参。恢复完整调用后核对 F12，恢复后的文件逐字节对照。 |
| 保护性反例 | 单测覆盖未知实参、宏限定名、失活分支以及合成调用只用于签名帮助。 |
| Unity 实机 | 2022.3.62f3、6.7.1f1、7.0.0b2 的 Metal Editor 用 VS Code 恢复后导出的源码复测。Shader 读回 `RGBA(17,29,43,255)`，Compute 读回 `17,29,43`。同轮验证了 18 项 `in`、`out`、`inout` 参数方向用例。 |

[VS Code 与 Unity 复现](../tests/unity-hlsl-qualified-prefix/README.md)

## 0.87.0 验收进展

隔离 VS Code 验证 `in float`、`out float2` 和 `inout uint` 的限定函数签名、F12、引用和精确改名。可写变量及无重复的 `yz` swizzle 命中精确 `out float2`。字面量、`const`、重复 swizzle 和跨尺寸回写触发保护。

Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 在 Metal 上重编译 VS Code 保存的改名版本，Shader 与 Compute 均读回 `11,29,43,58`。三版实测确认普通和显式 `in` 形参可传给精确 `out`，`const` 形参回写会报编译错误。

[VS Code 与 Unity 复现](../tests/unity-hlsl-qualified-output/README.md)

## 0.88.0 验收进展

隔离 VS Code 验证缺少内层路径、缺少内层成员、内层存在同名函数、内层参数数量不匹配及绝对限定。签名、F12、引用和重命名按相同规则选组。内层声明可能只在部分预处理分支中出现时，保留可能的外层候选并拒绝有歧义的改名。

Unity 2022.3.62f3、6.7.1f1、7.0.0b2 的 Metal Editor 对 11 个用例得出一致结果。真实 VS Code 导出只修改各自绑定的根函数与内层函数，并可通过原生复编译。

[VS Code 与 Unity 复现](../tests/unity-hlsl-namespace-fallback/README.md)

## 0.89.0 验收进展

隔离 VS Code 验证两个 Shader Pass 和两个 Compute Kernel 经由计算式 include 选中不同的限定函数重载。改变未保存的 `//! MODE` 或切换 Kernel 后，签名与 F12 同步更新。选定预览和静态模式都拒绝跨变体绑定不一致的重命名。

Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 Metal 使用同一夹具验证。原样编译的 Shader 两个 Pass 均读回 `17,19`，临时加入与编辑器预览等效的宏后分别读回 `17,19` 和 `29,31`。Compute 用实际 Kernel pragma 宏读回对应两组值。

[VS Code 与 Unity 复现](../tests/unity-hlsl-qualified-variant/README.md)

## 0.90.0 验收进展

Unity 2022.3.62f3、6.7.1f1、7.0.0b2 的 Metal Editor 对 36 个探针得出一致结果，包括跨命名空间的别名链、局部遮蔽、向量与矩阵、固定长度数组、结构体歧义及数值回写。已验证的同形状回写中，`int` 与 `uint` 的转换优先于整数与 `float` 的转换。临时值、常量及改变尺寸的回写对照被拒绝。

隔离 VS Code 验证签名、F12、引用和重命名共用绑定。实际导出仅修改向量重载声明和两个调用。三版 Unity 重编译导出文件后，Shader 与 Compute 均读回 `17,29,17,32`。对可能存在结构转换的不同结构体保留候选。

[VS Code 与 Unity 复现](../tests/unity-hlsl-alias-writeback/README.md) · [Omni Pro 验收范围](omni-pro-acceptance-scope.md)

## 0.91.0 验收进展

隔离 VS Code 对跨 include 的结构体别名链和函数返回值成员验证补全，并检查补全替换整个字段名。向量别名按底层尺寸补全分量。缺失成员、越界分量、混用分量名称、重复分量写入及向量扩宽均定位到对应字段、分量或赋值右侧。宿主另验证了带非 BMP 字符的 UTF-16 文档位置。

Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Metal Editor 使用同源的 13 个探针。6 个合法用例通过 GPU 读回，7 个诊断用例的错误信息与文件行号一致。Unity 的 `ShaderMessage` 在这三版未返回列号，精确范围由 VS Code 宿主用源码标记验证。

[VS Code 与 Unity 复现](../tests/unity-hlsl-alias-members/README.md)

## 0.92.0 验收进展

重载返回值的成员补全与签名及 F12 共用重载绑定。隔离 VS Code 验证限定调用、向量隐式转换、可写 `out` 与向量构造临时值对返回类型的影响。静态错误分别定位到完整调用、唯一不兼容实参或歧义的函数名，未知参数类型和宏实参保留判断。

Unity 2022.3.62f3、6.7.1f1、7.0.0b2 的 Metal Editor 使用 16 个同源探针，9 个合法用例的 GPU 读回结果一致，7 个错误用例的主诊断均定位到同一标记行。Unity 的 `ShaderMessage` 在这些用例未返回列号，VS Code 的字符范围由宿主测试验证。

[VS Code 与 Unity 复现](../tests/unity-hlsl-overload-return/README.md)

## 0.93.0 验收进展

Unity 实时编译保留手动命令，并增加默认关闭的工作区设置 `unityShaderAda.compileOnSave`。隔离宿主验证保存时传递当前 Pass 和变体、真实编译错误定位、修正后清除旧错误，以及连续保存只接收与最新版本匹配的结果。关掉设置后仍可手动编译。多 Pass 无法唯一匹配时会跳过自动编译，并在输出中提示定位到具体 Pass。

[Unity 实时编译回传联测](../tests/unity-live-bridge/README.md)

## 0.94.0 验收进展

隔离 VS Code 验证括号算术与三元结果、数组元素、向量分量、矩阵行及结构体数组字段的补全，替换范围覆盖完整成员名。矩阵形状冲突定位到运算符，非法三元条件与索引定位到各自表达式。未知类型和宏参数保持保守。

Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Metal Editor 对 35 个同源探针得出一致的 GPU 读回和编译诊断。实测覆盖标量广播、向量截断、逐分量三元、浮点索引向零截断，以及非标量索引和常量越界。Unity 返回诊断文件与行，列及完整范围由 VS Code 宿主校验。

[VS Code 与 Unity 复现](../tests/unity-hlsl-expression-members/README.md)

## 0.95.0 验收进展

保存自动编译覆盖已保存的 Compute Shader。单 Kernel 自动选中，多 Kernel 使用 VS Code 明确选中的 Kernel，Unity 使用源码声明的 Kernel 宏。实际 Unity 编译错误分别回传到 `.compute` 与 include 的物理行。修正后清理上一次错误，连续保存保留最新结果。

Unity 2022.3.62f3、6.7.1f1、7.0.0b2 的原生探针验证 `ComputeShader.IsSupported` 查询会触发选中 Kernel 的编译。保存编译联测使用 6.7 和 7 Beta 的 Live Testing 桥。用例验证未选的兄弟 Kernel 在其专用宏内失败时，有效的选中 Kernel 仍可单独编译。 [原生探针](../tests/unity-compute-import-api/README.md) · [保存回传联测](../tests/unity-live-bridge/README.md)

## 0.96.0 验收进展

Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Metal Editor 对 35 个 Shader 和 6 个 Compute 同源探针给出一致的 GPU 读回与编译结论。纹理参数允许标量广播及较宽向量截断。显式单分量向量或 `Load(int2)` 无法扩展成所需坐标，字面量 status 会被拒绝。结构化缓冲区的浮点标量索引按整数截断，向量索引或未知字段会报错。可写缓冲区的字段和整元素写入均有读回验证。

隔离 VS Code 核对 `Sample`、`Load` 及两类缓冲区的索引签名、活动参数、返回值和元素补全。诊断精确覆盖坏实参、错误参数数量的调用、非法索引和未知字段。资源覆盖目前集中在上述类型和操作。

[Unity 实测与 VS Code 复现](../tests/unity-hlsl-resource/README.md) · [Omni Pro 验收清单](omni-pro-acceptance-scope.md)

## 0.97.0 验收进展

Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的 Metal Editor 对 44 个 Shader 探针给出一致的编译结果和 GPU 读回。2D 纹理的 `SampleLevel` 和 `SampleGrad` 选中预期 mip。纹理数组的 `Sample` 可区分数组层，`SampleLevel`、`SampleGrad` 和 `Load` 可区分数组层及 mip。数组采样使用三分量坐标，两个梯度各用两个分量。`Load` 使用四分量纹素坐标。实测还覆盖偏移、clamp、status、标量广播、向量截断以及显式单分量向量被拒绝的情况。

隔离 VS Code 核对声明和方法补全、前缀替换、活动参数、未完成调用及类型化的返回分量。错误范围与同源 Unity 探针对照，覆盖参数数量、较窄坐标或梯度、字面量 status 及无效返回分量。

[Unity 实测与 VS Code 复现](../tests/unity-hlsl-texture-sampling/README.md) · [Omni Pro 验收清单](omni-pro-acceptance-scope.md)
