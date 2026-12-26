# HLSL 函数改名实机验收

Unity 6.7.1f1 在 Metal 上分别导入三个 Shader、编译 `FunctionRename` Pass，并逐个渲染到线性纹理、读取中心像素。

| Shader | 引用来源 | 期望 RGBA |
| --- | --- | --- |
| ScalarConsumer | 直接包含 `Geometry/Color.hlsl`，调用标量重载和同文件桥接函数 | `255,0,0,255` |
| VectorConsumer | 通过 `Geometry/Bridge.hlsl` 间接包含共享文件，调用向量重载 | `0,255,0,255` |
| IndependentConsumer | 定义自己的同名标量函数 | `0,0,255,255` |

将 VS Code 实际保存的改名文件目录交给运行器。原版和改名版各用一个独立临时 Unity 工程。运行器会检查共享声明和直接调用的文件确实发生过改动，再比较三个像素读回结果。

```sh
tests/unity-hlsl-function-rename/run.sh \
  /Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity \
  /path/to/renamed/Assets
```

省略第二个参数时只验证原版。这组验收只覆盖一个 Metal 环境中的局部场景及当前输出像素。

## VS Code 改名副本的实测结果

物理机的 Unity 6000.7.1f1 Metal A/B 通过，两个 Editor 都以 0 退出，三个着色器的原版与改名版像素均等于表中的期望值。

| 副本文件 | VS Code 保存内容的改动 |
| --- | --- |
| `Geometry/Color.hlsl` | 标量定义和 `ScalarBridge` 内的调用改为 `ShadeScalar`，向量重载保持原样 |
| `ScalarConsumer.shader` | 直接调用改为 `ShadeScalar`，`Frag` 定义及其 `#pragma fragment` 同时改为 `RenamedFragment` |
| `Geometry/Bridge.hlsl`、`VectorConsumer.shader`、`IndependentConsumer.shader` | 与原版逐字节一致 |

运行器最终输出 `PASS original and renamed pixels match`。
