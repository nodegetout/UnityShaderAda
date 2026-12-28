# Unity HLSL nested overload arguments

The ShaderLab fragment and Compute kernel share qualified overload declarations. A call to `Nested::Make` with a scalar selects the scalar `Select` overload. A vector result passed through `Nested::Relay` selects the vector overload. A scalar result passed through `Nested::Wrap` selects the nominal `NestedPayload` overload and supports direct access to its `tone` field.

Each result has its own output channel. The ShaderLab pixel is RGBA `13,30,64,255` and the Compute buffer is `13,30,64`. The runner also generates two negative cases for each asset type. `AmbiguousInner` calls `Select` with an ambiguous `Cross` result. `AmbiguousOuter` calls `Choose` with two resolved `Make` results. Both cases must report a Metal compiler ambiguity at the marked call line and name the ambiguous function.

```sh
node tests/unity-hlsl-nested-overloads/run.cjs /path/to/Unity 6000.7.1f1
npm run compile
node tests/hlsl-nested-overloads-host/run.cjs
```

The runner creates a temporary Built-in project and retains the project and Editor log on failure. `fixtures.cjs` exports the same positive assets and generated negative cases for the isolated VS Code host. To test a packaged build, set `ADA_EXTENSION_ROOT` to the `extension` directory of an extracted VSIX.

The Metal run passed on Unity 2022.3.62f3, 6000.7.1f1, and 7000.0.0b2. The ShaderLab errors point to line 17 and the Compute errors point to line 9 in both negative cases.


## 1.0.4 宏实参与精度

`ADA_HLSL_MACRO_ARGUMENTS=1` 将原 ShaderLab 和 Compute 夹具中的数值、
显式向量类型及构造器实参改为共享 HLSL 中定义的定参宏。原生测试继续
断言像素和 GPU 缓冲区数据。隔离 VS Code 验证悬停、活动签名、F12、
按重载查找引用和改名，并检查活动定义中的精确省略号诊断。

```sh
ADA_HLSL_MACRO_ARGUMENTS=1 node tests/unity-hlsl-nested-overloads/run.cjs /path/to/Unity editorVersion
ADA_HLSL_MACRO_ARGUMENTS=1 node tests/hlsl-nested-overloads-host/run.cjs
ADA_HLSL_PRECISION=1 node tests/hlsl-nested-overloads-host/run.cjs
```

精度宿主使用两种临时工程配置，分别对照 CGPROGRAM、无 include 的
HLSLPROGRAM 和 Compute。 [Unity 原生精度矩阵](../unity-macro-operators/README.md)
