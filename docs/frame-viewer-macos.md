# Frame Viewer 的 macOS 可行性评估

**macOS Frame Viewer 是面向 Apple Silicon 的试验性功能，后续开发暂缓。** UnityShaderAda 0.97.0 的回放适配器可加载自研 `renderdoc_mac` 的 Python 模块，并回放本机 Metal 和 Vulkan 样例。当前 Metal 着色器调试和 Unity 源码映射仍有依赖缺口。

Rider 的官方 Frame Viewer 当前仅支持 Windows。RenderDoc 上游也未将 macOS 或 Metal 列为正式支持平台。本报告针对工作区的自研 `renderdoc_mac` 分支，与上游发布版的平台支持分别记录。 [Rider Frame Viewer](https://www.jetbrains.com/help/rider/Frame_Viewer.html) · [RenderDoc 上游平台矩阵](https://github.com/baldurk/renderdoc#api-support) · [上游 macOS 构建说明](https://github.com/baldurk/renderdoc/blob/v1.x/docs/CONTRIBUTING/Compiling.md#mac)

## 实测环境与结果

macOS 27.2.1、arm64、CPython 3.13.5，使用 `renderdoc_mac` 提交 `96ad080d5` 的本地 RenderDoc 1.48 构建。适配器调用真实 Python 回放模块，读取该提交验证产物中的三份 `.rdc`，并在关闭后核对文件字节。以下样例为独立图形探针。

| 样例 | 已验证能力 | 观察到的限制 |
| --- | --- | --- |
| Metal 三角形 | 打开抓帧，读取 5 个事件及唯一绘制项；导出 64×64 颜色目标 PNG；中心像素 `(32, 32)` 为 RGBA `[0, 1, 0, 1]`。 | 适配器未取得顶点与片元着色器阶段，VSOut 要求的 `float4` 位置反射缺失，两种调试请求均返回 `debug_unavailable`。颜色目标可以预览和取值。 |
| Metal Compute | 打开抓帧并读取两次 Dispatch，事件为 `7` 和 `8`。直接调用回放模块从两个事件都读到了 Compute 读写纹理，并在同一位置读到不同像素值。 | `GetShader(Compute)` 返回空资源 ID，反射为空。现有适配器按已枚举的着色器阶段收集绑定，所以这两个 Dispatch 在插件中还没有纹理详情。 |
| Vulkan／MoltenVK 三角形 | 打开抓帧、读取着色器阶段和颜色目标、导出 PNG、查询中心像素、读取 3 个 VSOut 位置。顶点与片元调试请求均返回可读轨迹。 | 当前抓帧的两种调试轨迹均为 `sourceMapping: false`。原始 Unity Shader 的断点和源码单步仍待专用样例验证。 |

安装版 0.97.0 的隔离 VS Code 宿主也通过了真实回放。Metal 和 Vulkan 样例都通过打开抓帧、绘制筛选、纹理面板和中心像素读回。Vulkan 另通过按着色器入口筛选及顶点面板。Metal Compute 通过 Dispatch 事件筛选，绑定缺口与适配器实测一致。Vulkan 的两类调试轨迹通过 NDJSON 探针验证。

## 接入边界

- VS Code 视图和 NDJSON 协议可以继续复用。将 `unityShaderAda.renderDoc.pythonExecutable` 指向匹配 ABI 的本地 Python，并让扩展宿主启动的 Python 能加载 `renderdoc.so` 和同次构建的 `librenderdoc.dylib`。0.97.0 的适配器使用 RenderDoc 1.43 描述符接口，本次验证仅覆盖上述 1.48 构建及样例。 [扩展入口](../src/renderDocFrameView.ts) · [回放适配器](../tools/renderdoc/replay.py)
- Metal Compute 纹理可以作为独立于着色器名称与反射的绑定数据展示。当前内部描述符索引也需实测确认后再作为用户可见的槽位。Metal 的着色器筛选、VSOut、顶点与片元调试需要移植后端提供相应数据。完整的 Unity Shader 调试还要求能从调试轨迹映射回工程中的实际源码行。
- macOS 初期验收可先覆盖本地 `.rdc` 回放、事件筛选、颜色目标 PNG 和 GPU 像素。Unity 端另用独立的 macOS Player 夹具验证 Metal 抓帧及回放，再按渲染与 Compute 事件核对资源。BuiltinExample 保持只读，Windows 原生验收继续按现有优先级暂缓。

## 最小回放探针

从 UnityShaderAda 仓库根目录运行，使用与 macOS 模块同 ABI 的解释器。将抓帧路径换成自研构建的实际 `.rdc` 路径。

```sh
PYTHONPATH=/path/to/renderdoc/build-macos-arm64/lib python3.13 -B tools/renderdoc/replay.py <<'NDJSON'
{"id":"1","method":"open","params":{"path":"/absolute/path/to/metal_triangle_frame0.rdc"}}
{"id":"2","method":"inspect","params":{"eventId":4}}
{"id":"3","method":"shutdown","params":{}}
NDJSON
```
