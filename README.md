# UnityShaderAda
开发UnityShaderVSCode插件，支持2019.4+的版本

[开发计划与 Unity 版本兼容矩阵](docs/development-plan.md) · [Rider Shader Development 与 Frame Viewer 验收清单](docs/rider-acceptance-scope.md)

## 安装与使用

从 [Visual Studio Marketplace 安装 UnityShaderAda](https://marketplace.visualstudio.com/items?itemName=nodegetout.unity-shader-ada)，也可以在 VS Code 的扩展视图中搜索 `nodegetout.unity-shader-ada`。离线安装时，在扩展视图中选择「从 VSIX 安装」。

安装后打开包含 `Assets/` 和 `ProjectSettings/` 的 Unity 工程。在 `.shader` 文件中，将光标放在 `#pragma vertex` 的入口名、函数调用或 include 路径上，按 F12 查看定义。在 Shader 名称上悬停可查看 Editor 版本及 Graphics、Quality 管线设置。

扩展提供 Pass 局部与共享代码块导航、分层大纲、按上下文补全 ShaderLab 指令、include 路径补全、折叠和基础诊断。静态编辑功能可独立运行，也兼容 Unity Tools 的 `UnityShader` 语言模式。macOS 会检查标准 Hub 安装及 Hub 登记的外置 Editor，Windows 检查默认 Hub 目录中新旧 Editor 的 include 布局。其他安装布局可通过 `unityShaderAda.editorIncludes` 指定对应 Editor 的 `CGIncludes` 目录。

## 当前功能清单

实现基线为 **UnityShaderAda 1.0.5**。表中列出的能力已有实现，实机验收范围见对应记录。

| 功能 | 当前支持范围 |
| --- | --- |
| Shader 编辑 | ShaderLab、HLSL/CG、共享头文件和 Compute 的高亮、折叠、分层大纲、工作区符号搜索。大纲覆盖嵌套命名空间与 `typedef`。全文及选区格式化支持 `.editorconfig`、花括号和赋值空格规则。另有模板、代码片段、文档注释和 ShaderLab 颜色选择。 [格式配置](docs/shader-formatting.md) |
| HLSL 代码辅助 | 按作用域及编译上下文补全源码符号、字段、宏和关键字。签名提示、悬停、定义跳转、引用和重命名共用重载绑定，已验收复合实参、嵌套用户函数、定参宏实参、标量广播与向量截断，也覆盖随宏与图形 API 变化的返回类型。支持表达式成员补全及静态诊断。 [嵌套调用验收](docs/rider-expression-acceptance.md#0990-嵌套调用验收) · [平台返回类型验收](tests/unity-hlsl-platform-returns/README.md) |
| Unity 工程与变体 | 识别 Unity 版本与管线，解析工程、包和 Editor 内置 include。支持 Shader Pass／Compute Kernel 选择、共享 include 上下文切换、关键字组合、图形 API、失活分支灰显和 `//!` 临时宏预览。 |
| 跨文件及跨语言导航 | 支持 Shader、Pass、`Fallback`、`UsePass` 和 C# `Shader.Find` 的导航。Roslyn 按 Unity 已生成的 Editor 和 Player 编译上下文绑定 `Shader.Find`，支持跨文件、跨程序集常量及 C# 10 以上的常量插值。重命名可更新已确认的常量参数调用，保留共享常量及其他使用方。 [C# 验收和依赖](tests/unity-csharp-shader-symbols/README.md) |
| 纹理与缓冲区 | `Texture1D`、`Texture2D`、数组、Cube、3D、MSAA、可写纹理及各类缓冲区提供方法补全、签名和实参诊断。覆盖按通道 Gather、按样本读取和 DXC 泛型 `Load<T>`／`Store<T>`。两类结构化缓冲区分别显示只读和可写的元素引用。 [覆盖矩阵](tests/unity-hlsl-resource-api/README.md) |
| Unity 实时编译与预览 | Shader Pass 与 Compute Kernel 支持手动和保存后编译。保存共享 include 时，可触发唯一或明确选择的拥有者编译。错误回传到 VS Code Problems。支持保存的材质、网格和场景相机预览。实时功能需要 Unity 6.7 或更新版本及 VSIX 附带的 Live Testing 0.8.0。 [实时编译联测](tests/unity-live-bridge/README.md) |
| Frame Viewer | 支持读取本地 `.rdc` 的事件树、筛选、绑定资源、纹理和像素。顶点输出及调试依赖回放后端。**macOS（Apple Silicon）为试验性功能，后续开发暂缓。** Windows 原生 Unity 捕获验收继续暂缓。 [macOS 可行性评估](docs/frame-viewer-macos.md) |

### 已知缺口与待验收项

- **Rider 对照。** 在原 ShaderLab、Compute 与 C# 正对照中复测了 Quick Documentation，本机仍未捕获可读的 Rider 文档弹窗。UnityShaderAda 的悬停已通过隔离宿主。 [平台返回类型验收](tests/unity-hlsl-platform-returns/README.md)
- **编译上下文边界。** C# 语义模式使用 Unity 生成的 Bee 或 MSBuild 输入和 .NET SDK。运行时产生的名称、尚未编译的配置和未写入编译输入的生成器结果需单独核对。资源方法的可用性由目标编译器和图形后端决定。 [C# 验收和依赖](tests/unity-csharp-shader-symbols/README.md) · [资源覆盖矩阵](tests/unity-hlsl-resource-api/README.md)
- **帧调试。** 当前 macOS Metal 实测已覆盖基础帧检查。Metal 着色器反射、顶点与片元调试、原始 Unity Shader 的源码映射及 Unity Player 原生抓帧仍需验证或补齐。 [Rider 验收清单](docs/rider-acceptance-scope.md#frame-viewer-tool)

[1.0.5 验收记录](docs/rider-acceptance-scope.md#105-验收) · [1.0.4 验收记录](docs/rider-acceptance-scope.md#104-验收) · [1.0.3 验收记录](docs/rider-acceptance-scope.md#103-验收) · [1.0.2 验收记录](docs/rider-acceptance-scope.md#102-验收) · [1.0.1 验收记录](docs/rider-acceptance-scope.md#101-验收) · [1.0.0 验收记录](docs/rider-acceptance-scope.md#100-验收)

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

### 1.0.5 Player 编译上下文与宏类型别名

识别 Unity 2022.3 的 Bee Player 编译图，支持 Player 专属 `Shader.Find`
调用的导航、引用和跨语言改名。Unity 7 从共享缓存读取程序集时继续跟踪对应源码的未保存修改。HLSL 在类型声明的位置展开宏，
让宏定义的 `typedef` 和结构字段类型继续参与重载解析。

[验收记录](docs/rider-acceptance-scope.md#105-验收)

### 1.0.4 宏实参绑定、资源 API 和跨语言改名

已确定的定参宏在调用所在位置展开，展开后的表达式用于签名提示、悬停、F12、引用、重命名和诊断。Unity 实测拒绝可变参数宏，编辑器在已知活动宏定义的省略号处报错。Metal 精度验证区分 CG、裸 HLSL 与 Compute，读取 Unity 工程的 Shader Precision Model。纹理和缓冲区补全扩展到 1D、MSAA、按通道 Gather 和 DXC 泛型原始缓冲区方法。C# 改名根据已生成的 Editor／Player 编译输入更新常量计算所得的 `Shader.Find` 实参。

[三项验收和后端边界](docs/rider-acceptance-scope.md#104-验收)

### 1.0.3 共享 HLSL 快速文档

HLSL 宏悬停显示定义、源文件和可确定的展开结果。类型别名显示完整声明及已解析的底层类型，函数显示选定重载的签名。别名和函数显示命名空间及源文件，文档和平台宏候选跟随共享 include 的 Pass／Kernel 上下文。

[Rider 同夹具对照](docs/rider-shared-hlsl-quick-documentation.md) · [隔离 VS Code 与 Unity 复现](tests/unity-hlsl-platform-returns/README.md#103-共享-hlsl-快速文档)

### 1.0.2 ShaderLab 渲染状态结构导航

VS Code 大纲和面包屑可以定位到 Pass 或 SubShader 中的渲染状态，以及 Stencil 块中的比较和写入指令。光标在操作数上时仍显示所属指令，选择节点可跳到指令名。

[Rider 同夹具对照](docs/rider-quick-doc-macro-comparison.md) · [隔离 VS Code 与 Unity 复现](tests/unity-shaderlab-insight/README.md#102-渲染状态大纲与面包屑)

### 1.0.1 ShaderLab 快速文档和预处理补全

`Name`、`LOD`、`AlphaToMask` 和双面 Stencil 指令新增快速文档，`AlphaToMask` 提供指令及 `On`／`Off` 补全。HLSL 条件指令新增已收录 Unity 编译器宏的候选，切换目标后仍可补全其他图形 API 的宏。

[隔离 VS Code、Unity 和 Rider 验收记录](docs/rider-acceptance-scope.md#101-验收)

### 1.0.0 Unity 编译、跨语言绑定、资源 API 与格式化

新增手动 Compute Kernel 编译命令与共享 include 保存后编译、按 Unity 编辑器编译配置解析的 `Shader.Find` 常量、纹理与缓冲区方法诊断、命名空间和类型别名大纲及 `.editorconfig`。平台返回类型回归覆盖 ShaderLab 关键字、Compute Kernel pragma 宏和图形 API 投影。

[五项验收](docs/rider-acceptance-scope.md#100-验收)

### 0.99.0 HLSL 嵌套调用重载绑定

内层用户函数重载确定后，将其标量、向量或结构体返回类型用于外层实参推导。ShaderLab 和 Compute 的签名提示、悬停、F12、引用与重命名共享绑定结果。内层歧义会阻止依赖它的外层绑定，外层本身的歧义会定位到外层函数名。

[Unity 和隔离 VS Code 复现](tests/unity-hlsl-nested-overloads/README.md) · [验收记录](docs/rider-expression-acceptance.md#0990-嵌套调用验收)

### 0.98.0 HLSL 复合实参重载绑定

签名提示根据算术、三元、向量分量索引、数组索引及结构数组字段的表达式类型选择重载。悬停和 F12 显示对应的函数声明及返回字段。查找引用和重命名按重载区分 ShaderLab、Compute 和 HLSL 头文件中的调用。

[Unity 和隔离 VS Code 复现](tests/unity-hlsl-compound-overloads/README.md) · [Rider 对照与回归](docs/rider-expression-acceptance.md)

### 0.97.0 HLSL mip 采样和纹理数组

`Texture2D` 新增 `SampleLevel` 和 `SampleGrad`。编辑器补全 `Texture2DArray` 类型及其 `Sample`、`SampleLevel`、`SampleGrad`、`Load` 方法，按元素类型补全返回值分量。签名提示标明当前参数及数组层、mip 和梯度的坐标形状。诊断定位到可确定的错误实参、无效调用或返回分量。

[Unity 实测与 VS Code 复现](tests/unity-hlsl-texture-sampling/README.md)

### 0.96.0 HLSL 纹理和结构化缓冲区

`Texture2D` 补全 `Sample` 和 `Load`，提供坐标、偏移、clamp 和 status 的签名提示，并按纹理元素类型补全调用结果的分量。`StructuredBuffer<T>` 和 `RWStructuredBuffer<T>` 在输入 `[` 时提示索引签名，并按 `T` 补全元素的成员。错误范围覆盖不匹配的纹理实参、非法的缓冲区索引及可确定的未知字段。

[Unity 实测与 VS Code 复现](tests/unity-hlsl-resource/README.md)

### 0.95.0 保存后编译 Compute Kernel

启用 `unityShaderAda.compileOnSave` 后，保存 Unity 工程 `Assets` 内的 `.compute` 文件会在 Unity 中编译相应 Kernel。单 Kernel 文件可直接保存。多 Kernel 文件先运行 **UnityShaderAda: Select Compute Kernel**。Unity 使用源码里的 `#pragma kernel` 宏，Problems 显示编译消息，include 错误定位到头文件的实际位置。快速连续保存时只发布与当前保存版本匹配的结果。

此功能使用 Unity 6.7 或更新版本和随 VSIX 提供的 **UnityShaderAda Live Testing 0.7.0**。已安装旧版桥接包的工程可从新版扩展安装目录更新。 [VS Code 与 Unity 复现](tests/unity-live-bridge/README.md)

### 0.94.0 HLSL 表达式成员补全和错误定位

按 Unity 的形状转换推导算术、三元和索引表达式的结果。括号内的表达式和数组、向量、矩阵索引结果可补全合法分量或结构体字段。诊断定位到不兼容的矩阵运算符、三元条件、非法索引表达式或无效分量。小数索引按 Unity 实测向零截断后检查常量边界。

[VS Code 与 Unity 复现](tests/unity-hlsl-expression-members/README.md)

### 0.93.0 保存后在 Unity 编译 Shader Pass

在 VS Code 工作区设置中启用 `unityShaderAda.compileOnSave`。保存 Unity 工程 `Assets` 内的 `.shader` 后，扩展会通过已有的 Unity Editor 桥编译光标所在的唯一命名 Pass。只有一个可用 Pass 时会直接编译。当前选择的变体关键字会随请求发送，Unity 的编译诊断显示在 Problems。快速连续保存时保留最新源码对应的结果。

设置默认关闭。使用 Unity 6.7 或更新版本以及随扩展提供的可选 Unity Editor 包。**UnityShaderAda: Compile Shader Pass in Unity** 仍可手动触发。 [VS Code 与 Unity 复现](tests/unity-live-bridge/README.md)

### 0.92.0 HLSL 重载返回值与调用诊断

调用的重载确定后，成员补全跟随对应的结构体返回值或向量宽度，支持命名空间限定调用。可以证明参数数量不符时，Problems 标记完整调用。可以定位到单个不兼容实参时，标记实参。重载歧义标记函数名。依赖未确定宏或参数类型的调用保留候选。

[VS Code 与 Unity 复现](tests/unity-hlsl-overload-return/README.md)

### 0.91.0 HLSL 别名成员补全和错误定位

通过 include 声明的结构体别名可以补全多层字段和已知函数返回值的成员。向量别名按底层向量的宽度建议可用分量。编辑器将不存在的字段、无效分量及重复写入定位到各自的成员标记，将无效的向量扩宽定位到赋值右侧。无法确定结构体成员时会保留判断。

[VS Code 与 Unity 复现](tests/unity-hlsl-alias-members/README.md)

### 0.90.0 HLSL 类型别名与输出参数回写

签名提示、F12、引用和重命名按声明顺序解析命名空间与局部 `typedef` 链，覆盖显式尺寸的向量、矩阵和固定长度数组。签名保留声明里的类型拼写。同形状的 `int`、`uint` 和 `float` 回写参与 `out`／`inout` 排序。别名与底层类型形成歧义时，保留候选并阻止不安全的重命名。

[VS Code 与 Unity 复现](tests/unity-hlsl-alias-writeback/README.md)

### 0.89.0 变体内的限定函数重载

限定函数的签名提示和 F12 跟随当前 Shader Pass 或 Compute Kernel 使用的预处理分支，包含宏计算得到的 include 路径。引用和重命名继续检查使用该声明的各个编译上下文。

[VS Code 与 Unity 复现](tests/unity-hlsl-qualified-variant/README.md)

### 0.88.0 HLSL 命名空间回退

限定函数先按当前作用域查找同名重载组，再对该组排序。相对限定名在内层缺少同名函数时会查找外层，绝对限定名从根命名空间查找。内层已经声明同名函数时，参数不匹配只影响该重载组。

[VS Code 与 Unity 复现](tests/unity-hlsl-namespace-fallback/README.md)

### 0.87.0 HLSL 输出参数重载

限定函数的 `out` 和 `inout` 参数可识别类型精确匹配的可写局部变量、普通形参与无重复分量的向量 swizzle。签名、F12、引用和重命名使用相同绑定，只有可确认的回写才允许安全重命名。

[VS Code 与 Unity 复现](tests/unity-hlsl-qualified-output/README.md)

### 0.86.0 未完成的 HLSL 限定调用

输入 `Namespace::Function(value, ` 时，签名帮助会沿用限定名绑定，从当前命名空间列出候选，并使用已输入的局部变量或字面量选择可确定的重载。实参类型未知时保留候选。补齐调用后，F12 和签名提示仍指向相同重载。

[VS Code 与 Unity 复现](tests/unity-hlsl-qualified-prefix/README.md)

### 0.85.0 限定函数的重载绑定

命名空间中的函数声明和调用共用一套重载绑定，覆盖签名提示、F12、引用和重命名。能够确定的数值转换参与排序，已知有歧义的调用保留候选，并阻止影响这些调用的重命名。

[VS Code 与 Unity 复现](tests/unity-hlsl-qualified-overloads/README.md)

### 0.84.0 HLSL 重载签名提示

VS Code 依据可确定的实参类型和默认参数选中对应的源码重载。调用未写完时可利用已输入的参数，调用完整时会检查后续参数。宏别名、未选的图形 API 或不明确的实参使类型无法确定时，签名帮助保留原有候选和参数文档。

[VS Code 与 Unity 复现](tests/unity-hlsl-overload-signature/README.md)

### 0.83.0 HLSL 表达式类型诊断

在可确定局部类型的表达式中，编辑器会报告向量隐式扩宽、行列大小交错的矩阵加法，以及 `if`、`while` 中的非标量条件。诊断定位到赋值右侧、加号或条件表达式，并随 Live Testing 的活动分支更新。标量广播、向量截断和已验证的逐分量三元表达式保持可用。

[VS Code 与 Unity 复现](tests/unity-hlsl-expression-types/README.md)

### 0.82.0 `//!` 宏值 Live Testing

在 Shader Pass、`HLSLINCLUDE`/`CGINCLUDE`、Compute 或独立 HLSL 文件中添加单独的 `//! DEBUG;STEP:2` 行，可临时设宏并即时更新失活分支、补全和 F12。裸宏名等同于赋值 `1`。共享头按所选 Pass 或 Kernel 预览。真实 Unity 编译仍将标记作为注释处理。

[VS Code 与 Unity 复现](tests/unity-live-comment-macros/README.md)

### 0.81.0 HLSL 命名空间中的全局变量和类型

HLSL 支持按命名空间补全、跳转、查找引用和重命名全局变量、结构体及 `typedef`。绑定覆盖嵌套及重开的命名空间和跨 include 引用，并区分同名的其他命名空间与局部变量。当前作用域的未解析操作数继续使用同一符号图诊断。

[VS Code 与 Unity 复现](tests/unity-hlsl-namespace-binding/README.md)

### 0.80.0 Shader 源码文档注释

在受支持的声明上方键入 `///` 或 `//*`，VS Code 会生成 XML 或 Doxygen 文档注释，并把光标放在说明行。函数模板包含参数和非 `void` 返回值。悬停和签名帮助可读取已有注释中的说明、参数及返回值，ShaderLab 属性和普通宏也可显示源码文档。

[VS Code 与 Unity 复现](tests/unity-hlsl-doc-generation/README.md)

### 0.79.0 HLSL 宏替换列表的符号绑定

`#define` 替换列表中的宏名称按实际调用位置绑定。对象式别名和嵌套转发可跳转到调用时可见的定义，引用和重命名使用同一绑定。同一片段在不同调用处绑定不同定义，或涉及依赖原始拼写的字符串化和标记拼接时，保留不确定状态。

[VS Code 与 Unity 复现](tests/unity-macro-replacement-symbols/README.md)

### 0.78.0 HLSL 全局变量、类型和宏的共享绑定

ShaderLab 的 HLSL/CG 程序、Compute 与 include 使用同一套符号绑定处理全局变量、结构体、typedef 和源码宏。补全、F12、引用和重命名按局部遮蔽、include 顺序、Pass 和 Kernel 上下文解析。在能确定可见作用域的简单表达式中，未解析的值会显示警告。跨变体存在不一致的绑定或未知 include 时，重命名会保留源码并提示原因。

[VS Code 与 Unity 复现](tests/unity-hlsl-symbol-binding/README.md) · [历史 Omni Pro 对照记录](docs/omni-pro-parity.md)

### 0.77.0 C# `Shader.Find` 拼接字符串

`Shader.Find` 的普通和逐字字符串字面量可用 `+` 拼接，并支持括号和 `name:` 命名参数。可从任一字符串片段跳到 Shader，引用列表按调用计数，补全会利用同一调用中的其他片段。跨语言重命名保留拼接、注释和原有引号形式。

[VS Code 与 Unity 复现](tests/unity-csharp-concat-shader-find/README.md) · [Unity Shader.Find](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Shader.Find.html)

### 0.76.0 从共享 HLSL 选择 Compute Kernel

在共享头文件打开 **Select Include Context**，可以选择 ShaderLab Pass 或确实引用这个文件的 Compute Kernel。插件按 Kernel 宏解析字面和宏生成的 include 路径，并在选择后刷新条件分支和 F12。共享头文件与 `.compute` 编辑器可分别选择 Kernel。

[VS Code 与 Unity 复现](tests/unity-compute-include-owner/README.md)

### 0.75.0 从宏引入的 HLSL 反查所属 Pass

打开共享头文件后，使用现有 Pass 上下文选择器可以发现通过对象式宏或字符串化 include 引用它的 ShaderLab Pass。发现过程会尝试当前和默认关键字，再检查命名关键字组合。选择 Pass 后，跳转和灰显继续使用该 Pass 当前配置的变体。

[VS Code 与 Unity 复现](tests/unity-computed-pass-owner/README.md)

### 0.74.0 宏生成的 pragma include

`#include_with_pragmas` 可使用能确定路径的对象式宏或字符串化宏。选中 Pass 后，可切换头文件声明的关键字，预览其 `target` 和渲染器限制，并跳转到解析出的头文件。普通 include 也支持宏生成的尖括号路径。基于实测，Unity 2022.3 会从普通项目头文件读取编译 pragma，Unity 6.7 和 7 Beta 的同组测试只导入 HLSL。

[VS Code 与 Unity 复现](tests/unity-macro-pragma-include/README.md) · [Unity Include 指令](https://docs.unity3d.com/6000.0/Documentation/Manual/shader-include-directives.html)

### 0.73.0 宏生成的普通 include 路径

在选定的 Shader 变体或 Compute Kernel 中，普通 `#include` 可解析由对象式宏、定参函数式宏或 `#` 字符串化生成的带引号路径。对 include 实参按 F12 可打开活动头文件。代码补全和函数跳转使用这个上下文已经访问的头文件。带空格的文件名和原有字面路径也可以解析。

[VS Code 与 Unity 复现](tests/unity-macro-operators/README.md) · [HLSL 函数式宏参考](https://learn.microsoft.com/en-us/windows/win32/direct3dhlsl/dx-graphics-hlsl-appendix-pre-define-2)

### 0.72.0 变体预览支持 `##` 标记拼接

在变体的 `#if` 和 `#elif` 中，定参函数式宏的 `##` 按已验证的 Unity 编译行为展开实参，再拼接操作数边缘的标记。预览继续解析拼接生成的宏名称，支持数字拼接以及空操作数。在未知操作数或无效拼接可能改变结果时，保留相应分支。

[VS Code 与 Unity 复现](tests/unity-macro-operators/README.md) · [HLSL 函数式宏参考](https://learn.microsoft.com/en-us/windows/win32/direct3dhlsl/dx-graphics-hlsl-appendix-pre-define-2)

### 0.71.0 变体预览支持定参函数式宏

ShaderLab、HLSL/CG include 和 Compute 的变体预览可展开 `#if` 和 `#elif` 中的定参函数式宏，包括零参数宏、嵌套调用和通过对象式宏调用的别名。共享 include 跟随选定的 Pass 或 Compute Kernel。灰显和 F12 使用展开结果，保留当前源码及其位置。遇到尚无法确定的递归、可变参数、字符串化或令牌拼接时，预览保留可能的分支。

[VS Code 与 Unity 复现](tests/unity-function-macro-preview/README.md) · [HLSL 宏定义](https://learn.microsoft.com/en-us/windows/win32/direct3dhlsl/dx-graphics-hlsl-appendix-pre-define)

### 0.70.0 渲染器限制预览

当选中的图形 API 被当前 Pass 的编译指令明确排除时，程序起始处会提示原因，并提供切换 API 的入口。状态栏同步显示排除状态，编辑器仍提供静态导航。`only_renderers` 会替换允许列表，`exclude_renderers` 会从当前列表移除指定后端。共享 include 使用选定 Pass 的上下文。

[VS Code 与 Unity 复现](tests/unity-renderer-pragma-preview/README.md) · [Unity 图形 API 参数](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-ShaderCompilationAPIs.html)

### 0.69.0 SHADER_TARGET 变体预览

普通顶点和片元程序的变体预览会根据生效的 `#pragma target` 和可判定的 GPU 要求解析 `SHADER_TARGET`，用于悬停、宏补全、分支灰显和跳转。共享 include 跟随选中的 Pass。存在可能改变编译目标的未知条件时，预览保留可能的分支。

[VS Code 与 Unity 复现](tests/unity-shader-target-preview/README.md) · [Unity 内置宏](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-BuiltinMacros.html)

### 0.68.0 Unity 编译指令参数

在 ShaderLab 的 HLSL/CG 程序和 Compute 中，`#pragma target`、`require`、`only_renderers` 和 `exclude_renderers` 提供参数补全与悬停说明。条件型 `target` 的着色器模型后、`require` 的冒号后可补全当前 Pass 声明的关键字。替换会覆盖整个编辑中的参数，列表会过滤同一指令中已填写的值。

[VS Code 与 Unity 复现](tests/unity-compiler-pragma-completion/README.md) · [Unity 编译目标](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-ShaderCompileTargets.html) · [Unity 图形 API 参数](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-ShaderCompilationAPIs.html)

### 0.67.0 工作区符号搜索与文档大纲

使用 VS Code 的 **Go to Symbol in Workspace**（Quick Open 中输入 `#`）查找 Shader、Pass、属性、HLSL 函数和结构体成员，以及 Compute Kernel。父工作区可以搜索其中多个 Unity 工程的已关闭文件。未保存的修改会更新搜索结果。当前文档的大纲也会在 Properties、程序块和结构体下显示声明。

[VS Code 与 Unity 复现](tests/unity-shader-symbol-navigation/README.md) · [Rider 符号搜索](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html)

### 0.66.0 跟随变体的 HLSL 内置函数参数检查

内置函数的参数数量检查会使用当前 Pass、共享 include 或 Compute Kernel 的编译预览。条件指令增减参数时，诊断会随预览刷新。普通 include 的用户重载会参与判断。宏展开或未知分支可能改变调用时，编辑器保留不确定状态。

[VS Code 与 Unity 复现](tests/unity-variant-intrinsic-arity/README.md) · [Rider 变体检查](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html)

### 0.65.0 跟随变体的入口诊断

切换 Shader Pass、共享头文件的所属 Pass 或 Compute Kernel 时，入口检查会按当前预览上下文查找定义。共享入口只在所有适用上下文都能确认缺失时提示。Unity 2022.3 的项目 include 会参与入口 pragma 检查，6.7 和 7 使用 `#include_with_pragmas` 引入这些指令。

[VS Code 与 Unity 复现](tests/unity-variant-pragma-entries/README.md) · [Rider 入口与变体检查](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html)

### 0.64.0 Shader pragma 入口

`#pragma surface` 的主函数和 `vertex:`、`finalcolor:`、`finalgbuffer:`、`tessellate:` 回调提供函数补全、F12 和缺失入口提示。补全可以查找当前程序可见的 include。`#pragma geometry`、`hull`、`domain` 也会检查当前程序中的入口。在 Unity 7 工程里打开旧 Surface Shader 时，编辑器仍会报告版本不兼容。

[VS Code 与 Unity 复现](tests/unity-shader-pragma-entries/README.md) · [Rider HLSL 支持](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html)

### 0.63.0 跟随预览变体的语法诊断

选中 Shader Pass、共享 include 的所属 Pass 或 Compute Kernel 的变体后，括号与缺失 include 检查会随当前上下文更新。共享块的缺失 include 警告会在所有相关 Program 都能确定该引用失活时清除。宏、共享片段或未知分支可能改变括号配对时，编辑器继续使用静态检查。

[VS Code 与 Unity 复现](tests/unity-variant-syntax-diagnostics/README.md) · [Rider 变体检查](https://www.jetbrains.com/help/rider/Enabling-shader-keywords.html)

### 0.62.0 HLSL include guard 缩进

将 `unityShaderAda.formatting.indentIncludeGuard` 设为 `false` 后，使用层级预处理样式格式化 HLSL 头文件时，包裹整个文件的 `#ifndef` 和配对的 `#define` 不再增加一层缩进。头文件内嵌套的条件、代码块和已启用的 CBUFFER 缩进仍按各自规则处理。默认继续缩进 include guard。

[VS Code 与 Unity 复现](tests/unity-include-guard-format/README.md) · [ShaderLab Kit 格式化设置](https://marketplace.visualstudio.com/items?itemName=rgx-studio.shaderlab-kit)

### 0.61.0 自定义 include 搜索路径

在工程的 VS Code 设置中配置 `unityShaderAda.includeSearchPaths`，按顺序填写绝对路径或相对于 Unity 工程根目录的路径。补全、F12、符号和诊断先查找源码所在目录和 Unity Editor 的 include，再查这些附加目录。显式的 `Assets/…` 和 `Packages/…` 仍按 Unity 路径规则查找。此设置用于 VS Code 编辑和变体预览，Unity 编译时使用自身的 include 规则。

[VS Code 与 Unity 复现](tests/unity-custom-include-paths/README.md) · [ShaderLab Kit 配置](https://marketplace.visualstudio.com/items?itemName=rgx-studio.shaderlab-kit)

### 0.60.0 重置 Unity 工程的变体关键字

通过变体选择器或命令面板中的 **Reset Project Variant Keywords**，将当前 Unity 工程的 Shader Pass 和 Compute Kernel 恢复为声明的默认关键字。共享 include 按所选 Pass 找到所属工程。已选择的 Pass、Kernel、图形目标和静态模式会保留。命令在 VS Code 中更新预览状态。

[VS Code 与 Unity 验证](tests/unity-variant-project-reset/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.59.0 按图形 API 和编译阶段预览限定关键字

变体预览会按当前 API 和阶段处理 `multi_compile_local_vertex`、`shader_feature_fragment` 等声明。Metal 预览会区分顶点与片元关键字，OpenGL、GLES 和 Vulkan 按 Unity 的规则忽略阶段后缀。无法确定关键字可见性时，两侧条件分支保持可见。

[VS Code 与 Unity 验证](tests/unity-variant-stage-keywords/README.md) · [Unity 阶段限定关键字](https://docs.unity3d.com/cn/2022.3/Manual/SL-MultipleProgramVariants.html)

### 0.58.0 从源码开关 Shader 关键字

将光标放在关键字的 `#pragma` 声明或 `#if`、`#elif`、`#ifdef`、`#ifndef` 引用处，打开 **Quick Fix** 启用或禁用该关键字。变体分析会区分显式启用、隐式启用、关闭、抑制和剥离。同组启用多个关键字时，预览采用声明顺序中的优先项。可关闭该项，或从被抑制的关键字直接选择 **Make shader keyword … active**。

[VS Code 与 Unity 验证](tests/unity-variant-keyword-conflicts/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.57.0 从失活分支配置 Shader 变体

在状态栏选择变体后，确定失活的 `#if`、`#elif` 或 `#else` 上方会显示 **Configure variant**。点击可打开该 Pass 或 Compute Kernel 的变体选择器，光标留在其他 Pass 时也适用。共享 ShaderLab 代码块的提示会标出各自的 Pass，外部 include 使用已选的 Pass 上下文。

[VS Code 与 Unity 验证](tests/unity-variant-branch-lens/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.56.0 图像效果和 URP 全屏 Shader 模板

通过 **UnityShaderAda: New Shader** 生成 **Built-in Image Effect Shader** 或 **URP Full Screen Pass Shader**。两种模板都默认复制原色。调高材质的 **Grayscale Strength** 可逐步转为灰度，Alpha 保留原值。

- Built-in 模板由 `Graphics.Blit` 提供 `_MainTex`。 [Unity Graphics.Blit](https://docs.unity3d.com/2022.3/Documentation/ScriptReference/Graphics.Blit.html)
- URP 14 起可将模板材质指定给 Full Screen Pass Renderer Feature。配置屏幕颜色输入后，Shader 从 `_BlitTexture` 取样。支持 **Fetch Color Buffer** 的版本可用该选项读取当前相机颜色。 [Unity URP Full Screen Pass](https://docs.unity3d.com/6000.0/Documentation/Manual/urp/renderer-features/renderer-feature-full-screen-pass.html)

### 0.55.0 迁移 HLSL 返回类型

在返回类型或函数名处使用 **Refactor → Change return type of ‘…’ to ‘…’**。扩展同步原型、定义和各条返回语句，在已有调用处显式转换回原类型，保留下游重载和成员访问的输入类型。支持可验证的同形 `int`、`uint` 和 `float` 类型。实际取值和精度遵循 HLSL 的数值转换规则。

[VS Code 与 Unity 验证](tests/unity-hlsl-return-type/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.54.0 迁移 HLSL 输入参数类型

在参数声明或对应实参处使用 **Refactor → Change parameter ‘…’ type to ‘…’**。选中可验证的同形 `int`、`uint` 或 `float` 类型后，扩展同步声明和定义，为原有调用加上显式转换，并让函数体继续以原类型读取该参数。转换遵循 HLSL 数值规则，可能改变取值或精度。

[VS Code 与 Unity 验证](tests/unity-hlsl-parameter-type/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.53.0 为每个 HLSL 调用配置新增参数

在 HLSL 函数调用中输入一个额外的数值实参，选中它后打开 **Refactor → Configure arguments for ‘…’**。按文件和行号选择调用点并填写补充值，也可为所有调用设定统一值。选择 **Apply changes** 后，扩展验证各调用处的作用域、数值类型、原有实参的求值以及重载绑定，再一次更新原型、定义和调用。发起调用的额外实参保留原文。

[VS Code 与 Unity 验证](tests/unity-hlsl-configure-arguments/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.52.0 从 HLSL 调用新增参数

在调用中写入一个额外的数值实参，选中它后从 **Refactor** 新增参数。必填参数会同步更新原型、定义和其他绑定调用。可移植的常量会复用为补充值；动态实参的其他调用可使用类型明确的零值。可选参数会在可见声明上添加默认值，已有调用可继续省略。

[VS Code 与 Unity 验证](tests/unity-hlsl-add-parameter/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.51.0 移除未使用的 HLSL 参数

在输入参数或对应实参处使用 VS Code 的 **Refactor → Remove unused parameter**，可同步移除原型、定义和已绑定调用中的对应位置。原型提供默认值且调用已经省略该实参时，调用保持原样。扩展会复查重载绑定，并保留有副作用的求值和外部链接签名。

[VS Code 与 Unity 验证](tests/unity-hlsl-remove-parameter/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.50.0 HLSL 函数参数重排

在函数参数或调用实参上使用 VS Code 的 **Refactor → Move parameter left/right**，可一次更新原型、定义与已绑定的调用。扩展会在提交编辑前复查重载，注释随对应参数移动。Shader 入口、无法验证的宏，以及实参可能产生副作用的重排会被拒绝。

[VS Code 与 Unity 验证](tests/unity-hlsl-change-signature/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.49.0 HLSL 提取局部变量

选中完整的 HLSL 表达式后，使用 VS Code 的 **Refactor → Extract to local** 可生成带明确类型的 `const` 局部变量。同一代码块中存在可安全复用的等值表达式时，可选择一起替换。代码操作会检查求值位置、依赖写入和 `out`、`inout` 参数。

[VS Code 与 Unity 验证](tests/unity-hlsl-extract-local/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.48.0 HLSL 内联局部变量

在数值局部变量的声明或读取处，使用 VS Code 的 **Refactor → Inline local** 可将稳定、无副作用的初始化表达式替换到各读取点。替换保留声明的类型转换和运算优先级。变量被写入、传给 `out` 或 `inout`、依赖可能改变，或受未解析的宏影响时，编辑器会隐藏该操作。

[VS Code 与 Unity 验证](tests/unity-hlsl-inline-local/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.47.0 HLSL 分量访问检查

VS Code 会标记越界、命名规则混用、超过四个分量以及重复写入的 swizzle。合法的重复读取仍可用于复制分量。共享 include 按所选 Pass 和关键字重新检查。

[VS Code 与 Unity 验证](tests/unity-hlsl-swizzles/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.46.0 HLSL 构造器分量检查

向量和矩阵构造器提供的分量数有误时，VS Code 会标出构造器类型，并显示所需与实际分量数。检查会计算已知大小的变量、数组元素、swizzle 和嵌套构造器，并随所选变体更新。显式转换如 `(float4)0.25` 按转换语义处理。

[VS Code 与 Unity 验证](tests/unity-hlsl-constructor-components/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.45.0 HLSL 输出参数检查

VS Code 会在 `out` 或 `inout` 参数接收到不可写的实参时标出具体表达式。检查覆盖字面量、临时计算结果、只读变量和重复分量的 swizzle，也适用于 `sincos` 等内置函数的输出位置。诊断随所选变体更新，遇到可能匹配的普通输入重载、宏或未确定的声明时会暂缓报告。

[VS Code 与 Unity 编译、渲染验证](tests/unity-hlsl-output-arguments/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.44.0 随 Pass 和变体切换的 HLSL 诊断

切换共享 include 的 Pass、Shader 关键字、编译目标或 Compute Kernel 时，VS Code 会重新计算未读取局部变量和冗余赋值提示。编译上下文无法确定的分支会保留不确定状态，例如未选择的雾效和色彩空间。删除快速修复仍要求源码在静态检查中能证明可安全删除。

[VS Code 切换与 Unity 实机验证](tests/unity-hlsl-variant-diagnostics/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.43.0 HLSL 冗余赋值

当局部数值变量后来有读取，但某次初始化或赋值在所有可达路径上都未被读取时，VS Code 会标出该次写入。分析覆盖 `if`/`else`、循环和提前返回。简单字面量初始化可清除初值并保留声明，独立的字面量赋值语句可删除。带函数调用等潜在副作用的写入只显示提示。

[VS Code 与 Unity 渲染及 Compute 验证](tests/unity-hlsl-unused-assignments/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.42.0 HLSL 未读取的局部变量

VS Code 会在 Shader、共享 include 和 Compute 中标出从未读取的局部变量，包括声明后只被赋值的情况。对于独占一行、无后续写入的简单声明，如果没有初始化表达式或只使用字面量，可用快速修复删除。带函数调用、注释或其他复杂语句的声明只显示提示。

[编辑器与 Unity 像素、Compute 验证](tests/unity-hlsl-unused-locals/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.41.0 HLSL 结构体方法内的字段

在结构体的内联实例方法里直接使用字段名时，VS Code 支持补全、悬停、F12、查找引用和重命名。参数和块级局部变量优先绑定到自己的声明。字段改名会更新共享 include 中的隐式引用及各 Pass 中的显式引用。遇到条件编译造成的绑定歧义，或新名称会改变方法内其他名称的绑定时，扩展会拒绝该次重命名。

[VS Code 与 Unity 编译验证](tests/unity-hlsl-method-fields/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.40.0 HLSL 函数返回值成员

对于 `BuildPayload(1.0).inner.tint` 一类访问，VS Code 可以补全字段、显示类型、跳转到定义并查找引用。字段重命名覆盖能够在所有引用它的 Pass 中唯一绑定的访问，包括在共享 include 中声明的结构体。重载使用实参类型区分。当实参类型无法确定时，只有所有可能匹配的重载都返回同一类型，才提供字段结果。

[VS Code 与 Unity 编译验证](tests/unity-hlsl-return-members/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.39.0 Unity 场景相机预览

运行 **UnityShaderAda: Preview Saved Unity Scene Camera**，选择 `Assets/` 下保存的 `.unity` 场景和其中启用的相机。Unity 在独立的预览场景中使用当前渲染管线生成画面，VS Code 显示 128 × 128 PNG。启用 `unityShaderAda.livePreview.autoRefresh` 后，保存当前场景或同工程的 Shader 源文件会触发重新渲染。

此命令需要 **UnityShaderAda Live Testing 0.6.0** Unity 包。已验证 Unity 6.7.1f1 的 Built-in 管线和 Unity 7.0.0b2 的 URP 17.7.0。场景画面使用磁盘上保存的内容，Unity 中打开的场景和未保存编辑继续保留。

[Live Testing 桥接](unity/com.nodegetout.unityshaderada/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.38.0 Unity 网格与相机预览

在 Shader 文件中运行 **UnityShaderAda: Preview Shader on Mesh in Unity**。可使用内置球体、立方体、四边形，也可选择 `Assets/` 下导入的网格、Mesh 子资产与子网格。渲染使用 Unity 当前管线与隔离预览相机，可沿用保存材质的属性和本地关键字。在预览面板点 **Adjust camera** 可以调整方位角、仰角和视野。

此入口需要 **UnityShaderAda Live Testing 0.5.0** Unity 包。启用自动刷新时，预览会在当前网格、材质或关联 Shader 源文件变化后重新渲染。

[Live Testing 桥接](unity/com.nodegetout.unityshaderada/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.37.0 使用保存的 Unity 材质预览 Pass

在 Unity 选择一个 `Assets/` 下保存的材质，或选择使用该材质的 GameObject。回到 VS Code 的对应 Shader，运行 **UnityShaderAda: Preview Shader Pass with Unity Material** 并选择 Pass。预览读取材质的颜色、贴图和本地关键字。要使用 Shader 默认属性，运行 **Preview Shader Pass in Unity**。

安装或更新配套的 **UnityShaderAda Live Testing 0.4.0** Unity 包后才可使用此命令。启用 `unityShaderAda.livePreview.autoRefresh` 时，当前预览使用的材质保存后会自动刷新。

[Live Testing 桥接](unity/com.nodegetout.unityshaderada/README.md) · [对标和验收记录](docs/shader-parity.md)

### 0.36.0 HLSL 字段引用与重命名

可从结构体字段声明或使用位置在 VS Code 查找引用和重命名。索引覆盖同一 Unity 工程里引用该字段的 Shader Pass 和 include，包括嵌套字段和数组元素。编辑仅作用于能唯一确定的字段；若同一源码位置在不同 Pass 绑定到不同字段或向量分量，UnityShaderAda 会拒绝改名。

[对标和验收记录](docs/shader-parity.md)

### 0.35.0 HLSL 嵌套字段和数组元素

结构体字段补全、悬停与 F12 支持 `container.inner.position`、`elements[i].position` 和 `container.entries[i].texCoord`。只有接收器类型明确且数组已填写相应维数的下标时，才显示字段建议。

[对标和验收记录](docs/shader-parity.md)

### 0.34.0 HLSL 结构体字段补全与跳转

对用户定义的 HLSL `struct`，在变量或参数后键入点号可补全其直接字段。字段定义可位于当前 Pass、共享代码块或已解析的 include。悬停显示声明，F12 跳转到字段。建议随接收器的词法作用域、当前 Pass 和选中的变体更新。

[对标和验收记录](docs/shader-parity.md)

### 0.33.0 HLSL 源码文档

悬停自定义 HLSL 函数或打开签名帮助时，可以查看声明旁的 Doxygen 注释。支持 `///`、`//!`、`/** */` 和 `/*! */`，以及 `@brief`、`@param`、`@return`。文档关联到当前 Pass、变体和重载，也可从已解析的 include 读取。

[对标和验收记录](docs/shader-parity.md)

### 0.32.0 RenderDoc 绑定 Shader 筛选与 Allman 格式化

在 **RenderDoc Events** 菜单中选择 **Filter RenderDoc by Bound Shader**，按捕获记录中的 Shader 名称、入口函数或精确资源 ID 筛选绘制与 Dispatch 事件。首次筛选分批建立索引，可取消，后续搜索复用它。Windows 原生捕获仍待验收。

将 `unityShaderAda.formatting.braceStyle` 设为 `allman` 后，文档和选区格式化会把可拆分的行末左大括号移到下一行，保留换行符和注释。Unity 6.7 已编译隔离 VS Code 保存的格式化 Shader。默认值为 `preserve`。

[RenderDoc 回放适配器](tools/renderdoc/README.md) · [功能验收记录](docs/shader-parity.md)

### 0.31.0 RenderDoc 帧事件筛选

在 **RenderDoc Events** 中可以按事件名称或精确 ID 搜索整个捕获，也可以只显示带绘制标志的事件。筛选结果保留祖先节点，并显示实际匹配数。清除筛选会恢复已打开的事件树。

[模拟回放与宿主测试](tools/renderdoc/README.md)

### 0.30.0 RenderDoc 调试关联 Unity 工程源码

当捕获中的着色器源码行与 Unity 工程内唯一匹配的文件一致时，VS Code 可在该文件中命中普通源码断点。若源码不一致、候选不唯一或调试期间编辑了映射文件，则使用只读的捕获源码。

已通过模拟回放与 VS Code 联测。Windows 原生捕获仍待验收。[调试与复现步骤](tools/renderdoc/README.md)

### 0.29.0 平台宏、着色阶段与预处理格式化

变体目标可分别选择图形 API、桌面或移动平台，以及 Vertex、Fragment、Geometry、Hull 或 Domain 阶段。Compute Kernel 使用 Compute 阶段。各选项独立影响当前 Pass 的宏补全、分支和跳转。

`unityShaderAda.formatting.preprocessorStyle` 支持层级缩进、随代码缩进、指令顶格和保留指令原样。默认继续使用层级缩进。[平台宏的 Unity 实测](tests/unity-variant-platform/README.md)

### 0.28.0 括号检查与 Unity 拼写修复

ShaderLab 和 HLSL 会在 Problems 中定位不匹配的括号。对可以确定来源的 Unity 和 URP 符号，扩展提供拼写提示和快速修复。修复仅替换当前标识符。

[Unity 编译对照](tests/unity-shader-diagnostics/README.md)

### 0.27.0 Unity 文档与常量缓冲区格式化

悬停可查看常用 Unity 全局变量和宏，以及当前程序包含的 Built-in、URP 或 SRP Core 函数的文档。同名项目函数优先显示自己的源码。

启用 `unityShaderAda.formatting.indentCbuffer` 后，格式化会缩进已配对的 `CBUFFER_START` 和 `CBUFFER_END` 内部。该选项默认关闭。[常量缓冲区 Unity 实测](tests/unity-cbuffer-format/README.md)

### 0.26.0 Compute Kernel 上下文

在 `.compute` 文件中运行 **UnityShaderAda: Select Compute Kernel**，可以按对应的 `#pragma kernel` 宏查看分支、补全和定义。变体选择按 Kernel 保存。切换到 **All kernels** 时，编辑器保留由 Kernel 宏决定的候选分支。

[Unity Compute Dispatch 验收](tests/unity-compute-variants/README.md)

### 0.25.0 变体声明组合数

在 Shader 程序或已选 Pass 的共享 include 中运行 **UnityShaderAda: Show Declared Variant Combinations**。选择器显示剥离后的声明组合数。关键字在多组间重复时显示上界，pragma 来源不完整时显示已知组的乘积。

[六种组合的 Unity 实测](tests/variant-combinations-unity/README.md)

### 0.24.0 RenderDoc GPU 像素数值

在二维颜色纹理预览中选定像素，点击 **Read GPU pixel** 可查看当前 mip、切片和采样点的浮点或整数通道值。界面同时保留 PNG 显示值，便于检查 HDR 数值和负值。

模拟回放与隔离 VS Code 已联测。Windows 原生捕获仍待验收。[回放与复现步骤](tools/renderdoc/README.md)

### 0.23.0 Pass 变体剥离

变体选择器识别当前 Pass 内无条件的 `#pragma skip_variants`，标出已剥离的关键字，并保留仍可用的选项和无关键字分支。切换 Pass 后，选择器按新 Pass 的声明和剥离列表重新计算。

[Unity 变体剥离实测](tests/unity-variant-skip/README.md)

### 0.22.0 共享 include 的变体声明

命名关键字选择器读取当前 Pass 引用的无条件变体声明，并显示声明文件和行号。Unity 6.7 从 `#include_with_pragmas` 读取，Unity 2022.3 配置也会检查项目内普通 include。切换共享 include 的 Pass 时，保留各 Pass 的选择。遇到无法评估的 pragma 来源时，编辑器保留全部源码分支。

[共享变体验收步骤](tests/unity-pragma-include/README.md)

### 0.21.0 HLSL 语义高亮与 ShaderLab Tags 格式化

支持语义高亮的 VS Code 主题可以区分 HLSL 内置函数、语义标注、常用 Unity 全局变量和矩阵、实例化宏。各程序块遵循自己的声明，也支持独立 HLSL 与 Compute 文件。

启用 `unityShaderAda.formatting.tagsSingleLine` 后，文档格式化可以将简单多行 `Tags` 折叠成一行。选区格式化只折叠完整选中的块，默认保留多行布局。

[Unity Tags 实测](tests/unity-shaderlab-tags/README.md)

### 0.20.0 HLSL 内置函数与语义

常用 HLSL 内置函数提供悬停文档、签名与参数片段，语义标注位置提供 `SV_Target`、`TEXCOORD0` 等候选。无需展开 include、宏或条件分支的 HLSL 程序和 Compute 内核可显示确定的内置函数参数数量错误。

[VS Code 与 Unity 编译验证](tests/unity-hlsl-builtins/README.md) · [Windows RenderDoc 原生验收夹具](tests/renderdoc-native/README.md)

### 0.19.0 RenderDoc 顶点与片元调试预览

在 **VSOut positions** 的一行上选择 **Debug**，或在当前事件的输出附件中选定像素后选择 **Debug pixel**。VS Code 会在捕获的只读源码上打开调试会话，可查看 Shader 输入、每步变量变化和调用栈，并在已记录的源码行设置断点或单步。

当前使用有限长度的捕获轨迹。Windows 原生 Unity 捕获仍待验收。[调试配置与复现步骤](tools/renderdoc/README.md)

### 0.18.0 RenderDoc 顶点输出预览

选择有顶点 Shader 的 RenderDoc 事件，再打开 **VSOut positions**。面板按实例和广播视图分页显示输出元素、索引、顶点位置及裁剪空间 XYZW。当前读取反射可识别的 32 位浮点位置输出。

macOS 隔离 VS Code 已通过模拟回放联测。Windows 原生捕获仍待验收。[回放与复现步骤](tools/renderdoc/README.md)

### 0.17.0 保存时刷新 Unity Shader 预览

启用 `unityShaderAda.livePreview.autoRefresh` 后，保存当前预览的 Shader 或同一 Unity 工程中的 CG/HLSL include，会让已打开的预览重新渲染。刷新沿用所选 Pass 和变体关键字，预览开关默认关闭。

[自动预览实机测试](tests/unity-live-render/README.md)

### 0.16.0 RenderDoc 纹理与 PNG 像素预览

从 RenderDoc 事件的绑定列表选择一个二维纹理，可在侧边打开 PNG 预览。面板显示实际 mip 和切片，支持选择其他可预览的子资源，并显示指针所在像素的 PNG RGBA 值。纹理只在当前事件中查找，导出使用临时文件。

适配器、像素读取和 VS Code 纹理面板已用模拟回放模块联测。Windows 原生捕获、体积纹理、原始像素与顶点或片元调试仍待验收。参见 [Windows 配置与测试步骤](tools/renderdoc/README.md)。

### 0.15.0 RenderDoc 捕获浏览预览

运行 **UnityShaderAda: Open RenderDoc Capture**，在 VS Code 文件资源管理器中分页浏览本地 `.rdc` 的动作树。选择事件可查看图形 API、图元拓扑、Shader 阶段入口，以及绑定纹理的尺寸、格式和资源槽。打开捕获由用户发起，Python 路径通过用户设置 `unityShaderAda.renderDoc.pythonExecutable` 配置。

目前通过了模拟回放模块与 VS Code 的端到端测试。原生 Windows RenderDoc 回放、纹理像素预览、顶点数据和源码调试仍待验收。安装与复现步骤见 [RenderDoc 回放适配器](tools/renderdoc/README.md)。

### 0.14.0 HLSL 跨文件函数重构

在 Shader 程序或共享 include 中，可查找可确定绑定的 HLSL 函数引用、跳到定义并重命名。从 ShaderLab 或 Compute 的入口 `#pragma` 开始重命名也会更新对应的定义。扩展按各 Pass 的 include 顺序和可确定的实参类型区分重载。如果条件、宏或不明确的调用可能改变绑定，就会拒绝编辑。

[跨文件重构实机测试](tests/unity-hlsl-function-rename/README.md)

### 0.13.0 ShaderLab 快速文档与参数补全

在 ShaderLab 的结构命令、渲染状态或属性类型上悬停，可查看语法与 Unity 官方文档。输入 `Blend`、`BlendOp`、`ColorMask`、裁剪、深度或 Stencil 命令的参数时，VS Code 提供当前参数位置的候选值。接受补全只替换当前操作数。

[参数补全实机测试](tests/unity-shaderlab-insight/README.md)

### 0.12.0 Unity Shader Pass 预览

在已保存的 `.shader` 文件中运行 **UnityShaderAda: Preview Shader Pass in Unity** 并选择 Pass。Unity 用当前图形后端渲染一个 128 × 128 离屏图像，VS Code 在侧边显示结果。预览沿用相同命名 Pass 的显式变体选择，编译错误定位到 Problems。修改该工程的已打开 Shader 或 include 后，可重新运行命令刷新图像。

此功能使用随 VSIX 附带的 UnityShaderAda Live Testing Editor 包 0.3.0。预览适用于以白色输入纹理测试的屏幕空间 Pass。场景、网格和材质资产预览列在对标矩阵中。

[实时渲染联测](tests/unity-live-render/README.md)

### 0.11.0 HLSL 局部重构与 UNITY_VERSION

在 ShaderLab 的 CG/HLSL 程序、include 或 Compute 中，可对可确定绑定的函数参数和局部变量使用 **Go to Definition**、**Find All References** 和 **Rename Symbol**。重命名按声明和作用域定位，在有名称冲突、预处理或 include 上下文不明确时会拒绝执行。

悬停 `UNITY_VERSION` 可查看当前工程的编译器数字宏。启用变体预览后，插件也用这个值解析版本条件。Unity 2022.3.62f3、6.7.1f1 和 7.0.0b2 的值已通过各自的 Shader 编译器验证。

[HLSL 重构实机测试](tests/unity-hlsl-local-rename/README.md) · [Unity 版本宏实机测试](tests/unity-version-macro/README.md)

### 0.10.0 使用 Unity 材质的变体

在 Unity 中选择材质资产，或选择带 Renderer 的 GameObject。在 VS Code 的 Shader 程序或已选 Pass 的共享 include 中运行 **UnityShaderAda: Use Selected Unity Material**。选定材质后，当前 Pass 的预览会按材质启用的局部关键字更新，影响代码灰显、补全和跳转。选择多个匹配材质时，可从列表中挑选一个。

此功能要求附带的 UnityShaderAda Live Testing Editor 包 0.2.0。同步按需读取 Unity 当前选择，适用于可以从材质关键字确定的显式 Shader 变体组。全局关键字、材质 Inspector 属性和场景持续同步仍在对标矩阵中。

[材质与 VS Code 联测步骤](tests/unity-material-selection/README.md)

### 0.9.0 图形 API 和着色阶段预览

在 Shader 程序内运行 **UnityShaderAda: Select Variant Graphics API or Stage**，或在 **Select Shader Variant** 菜单中打开相同选项。每个 Pass 可独立选择 Direct3D 11、OpenGL Core、OpenGL ES 3、Metal 或 Vulkan，以及顶点或片元阶段。选择作用于灰显、宏补全和定义跳转，共享 include 跟随当前选定的 Pass。每一项都可单独切回 **Automatic**，在没有足够信息时保留可能的分支。

该命令设置的是 VS Code 的源码预览上下文。实时编译由 Unity 使用其当前图形后端执行。

[Unity Metal 阶段实测](tests/unity-platform-stage-import/README.md)

### 0.8.0 ShaderLab 颜色选择器

VS Code 在 `Properties` 块中的 `Color` 默认值旁显示色块。使用颜色选择器编辑 RGBA 值时，原有注释和换行会保留。每个通道都在 0 到 1 范围内时可使用选择器，超出范围的 HDR 值可直接在源码中编辑。

[颜色选择器实机测试](tests/unity-color-smoke/README.md)

### 0.7.0 Shader 模板与 Unity 实时编译

- **UnityShaderAda: New Shader** 从 Built-in Unlit、Built-in Surface、URP Unlit、HDRP Unlit 和 Compute 模板创建待保存文档。ShaderLab 和 HLSL 中也可插入常用片段。
- **UnityShaderAda: Compile Shader Pass in Unity** 让打开该工程的 Unity Editor 编译选定 Pass。在同一个可唯一匹配的命名 Pass 中，命令沿用编辑器当前选中的显式变体关键字。编译诊断显示在 VS Code Problems，完整结果写入 **Unity Shader Live Testing** 输出。重新编辑或执行 **Clear Unity Compiler Diagnostics** 会清除当前结果。

实时编译需要从 Unity Package Manager 选择 **Add package from disk**，指向 VS Code 扩展安装目录内 `unity/com.nodegetout.unityshaderada/package.json`。这个可选 Unity Editor 包要求 Unity 6.7 或更新版本。打开 Unity 工程中的已保存 `.shader` 后即可调用命令。实时编译当前覆盖项目 `Assets` 下的 Shader，使用当前 Unity Editor 的图形后端。场景和材质联动、渲染预览、以及平台切换见对标矩阵。

[端到端实时编译测试](tests/unity-live-bridge/README.md) · [模板实机测试](tests/unity-template-smoke/README.md)

### 0.6.0：Shader 重构、C# 调用和格式化

- 在 Shader、命名 Pass、Fallback、UsePass 和可静态解析的 C# Shader.Find 参数上，可查找引用和执行跨文件重命名。UsePass 中的 Pass 名保持大写。目标名称冲突或涉及只读依赖时，重命名会拒绝生成编辑。
- 在 C# Shader.Find 的字符串参数内，可补全当前 Unity 工程的 Shader 名，并用 F12 跳到 Shader 声明。可直接使用 VS Code 内置 C# 语言模式。
- VS Code 的 **Format Document** 和 **Format Selection** 可整理 ShaderLab/HLSL 的缩进，保留代码标记、行尾格式与多行注释内容。

C# `Shader.Find` 常量参数按 Unity 已生成的编译上下文解析。运行时名称、尚未生成编译上下文的配置，以及编译输入未列出的源生成器输出需单独核验。

```sh
npm test
node test/host/shader-find-run.cjs
ADA_REFACTOR_TEST=1 node test/host/shader-find-run.cjs
node test/host/format-run.cjs
```

使用本机 Unity 6.7 复现 VS Code 改名后实际导入并编译的结果：

```sh
ADA_REFACTOR_UNITY=/path/to/Unity node test/host/shader-find-run.cjs
```

### 0.5.0：Compute、ShaderLab 名称与 Unity 编译诊断

- 在 `.compute` 中补全 `#pragma kernel` 和函数名，F12 跳到内核函数，大纲显示内核声明，并在可静态确认时提示缺失函数。
- `Fallback` 补全 Shader 名称，`UsePass` 补全 Shader/Pass 名称。F12 跳到名称声明；工作区符号搜索可查找 Shader 和 Pass。
- 调用 HLSL 函数时显示同文件、共享代码块和可解析 include 中的重载签名，并标出当前参数。活动变体只提供对应分支的签名。
- **UnityShaderAda: Import Unity Compiler Log** 可将本工程的 Unity 日志中带源码位置的 Shader 报错导入 VS Code Problems。**UnityShaderAda: Clear Unity Compiler Diagnostics** 清除导入结果。

[逐项对标与验收矩阵](docs/shader-parity.md) · [Unity 6.7 Compute 实机验证](tests/unity-compute-import/README.md)

### 0.4.0 P1 预览：Shader 变体和共享 include

1. 在 `.shader` 的 `CGPROGRAM` 或 `HLSLPROGRAM` 内使用命令 **UnityShaderAda: Select Shader Variant**，或点击状态栏的 **Variant**。对显式声明的 `shader_feature` 和 `multi_compile` 组选择一个关键字。**Default variant** 清除手选项，**Static source** 显示全部源码分支。
2. 打开被引用的 `.hlsl`、`.cginc` 或 `.hlslinc`，用 **UnityShaderAda: Select Pass Context** 或状态栏的 **Pass**，选择包含它的 Shader 程序。选择在当前 VS Code 窗口中生效。
3. 已确定不活动的代码会灰显。补全和 F12 根据所选 Pass、关键字与 include 位置的宏状态查找活动定义。

首轮预览从工作区的 `Assets` 和 `Packages` 发现 Shader，可以沿多层 include 查找 Pass。预览包含显式关键字组、常见整型条件表达式和对象宏。隐式 Unity 关键字组、完整函数式宏展开，以及从 Unity 场景、材质或当前目标平台自动同步关键字由后续迭代处理。未知条件会保留可能的源码分支。

```sh
npm test
ADA_VARIANT_TEST=1 ADA_UNITY_VERSION=6000.7.1f1 node test/host/run.cjs
```

同一个临时 Shader 的两个 Pass 与两种关键字状态已在 Unity 6.7.1f1 的 Metal 渲染中核对。VS Code 实测使用同一夹具验证 F12 和补全。[Unity 实机验证与复现步骤](tests/unity-variant-import/README.md)

### 0.3.0 源码补全

UnityShaderAda 在当前 Pass 的表达式中补全可见变量、参数、结构体、类型别名和函数。在 `#pragma vertex` 等入口指令的参数位置提供函数候选。宏补全依照当前游标前的 `#define` 和 `#undef`，并提供同一程序显式声明的 `shader_feature`、`multi_compile` 关键字。P0 采用静态作用域，变体求值与筛选属于 P1。

在隔离 VS Code 宿主中只安装 UnityShaderAda 即可复现，语法模式由 VS Code 内置的 ShaderLab/HLSL 提供。支持 Unity Tools 的 `UnityShader` 模式。

```sh
npm test
ADA_PREPROCESSOR_TEST=1 node test/host/run.cjs
node test/host/builtin-symbols-run.cjs /path/to/BuiltinExample
```

BuiltinExample 实测包含 `_ReflectionTex`、`_ReflectionIntensity`、`screenUV`、片元参数 `i` 以及 `vert` 和 `frag` 函数。宿主检查源码文件校验值，宏与关键字使用独立的临时 Shader 夹具。

### 0.2.0 P0 验收

| 组合 | VS Code 验收 | Unity Editor 验收 |
| --- | --- | --- |
| 2019.4.41f2 Built-in / URP 7.3.1 | 入口导航通过，分别定位到本机 Editor 内置源码和官方 Registry 的实际 URP/Core 源码 | Apple Silicon 本机缺少 Rosetta，Intel Editor 无法启动 |
| 2022.3.62f3 Built-in / URP 14.0.12 | 在外置盘 Editor 中通过 Built-in 和 URP 库定义导航；同名 Pass 入口和未保存诊断回归通过 | 无外部包依赖的 Built-in Pass 已编译；URP 实机编译待验证 |
| 6.0 URP 17.0.3 / 6.1 URP 17.1.2 | 使用固定版本锁文件，在真实 VS Code 宿主确认同一份源码仅在 17.1 触发精确的 `_FORWARD_PLUS` 弃用提示 | 本机没有这两个版本的 Editor |
| 6.7.1f1 Built-in / 7.0.0b2 | 同一 Surface Shader 在 6.7 可跳到 `surf`，7.0 在 `#pragma surface` 上准确报错 | 6.7 同步编译成功，7 Beta 的实际编译器在同一行报告 Surface Shader 不受支持 |
| 7.0.0b2 URP / HDRP 17.7.0 | 两条流水线库定义跳转通过；语言服务器与单元测试验证已配置 HDRP 的工程只发出一次项目级弃用通知 | 活动 URP 和 HDRP 各自的测试 Shader 均通过一个 Metal Pass 的导入和同步编译 |
| Windows | 旧版和新版的 Editor 路径解析单元测试通过 | Windows VS Code 安装与 Unity 实机验收待执行 |

安装和扩展宿主验证在 macOS 上完成。BuiltinExample 的 Unity 6.7 Built-in 源码导航已由用户试用确认。

```sh
node test/host/forward-plus-run.cjs
ADA_UNITY_VERSION=2022.3.62f3 ADA_ENTRY_TEST=1 node test/host/run.cjs
ADA_UNITY_VERSION=6000.7.1f1 ADA_SURFACE_TEST=1 node test/host/run.cjs
ADA_UNITY_VERSION=7000.0.0b2 ADA_SURFACE_TEST=1 node test/host/run.cjs
```

[2019.4 URP 7.3.1](tests/unity-import/results/2019.4.41f2-urp7.md) · [2022.3 URP 14.0.12](tests/unity-import/results/2022.3.62f3-urp14.md) · [Surface Shader 实机迁移验证](tests/unity-surface-import/README.md) · [Unity 7 Beta HDRP 实机验证](tests/unity7-hdrp-import/README.md)
