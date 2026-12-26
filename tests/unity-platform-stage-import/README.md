# Unity 平台与着色阶段宏实机验收

```sh
tests/unity-platform-stage-import/run.sh \
  /Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity \
  6000.7.1f1
```

运行器新建临时 Unity 工程，导入并同步编译 `PlatformStage.shader` 的 Built-in Pass，在 Metal 上渲染到线性 render texture 后读取中心像素。红色通道来自顶点程序写入的插值量，绿色通道来自片元程序，蓝色通道来自图形 API 条件。三个通道均为 255 才通过。

| 通道 | 验收条件 | 未命中时的输出 |
| --- | --- | --- |
| 红 | 定义 `SHADER_STAGE_VERTEX`，未定义 `SHADER_STAGE_FRAGMENT` | 0 |
| 绿 | 定义 `SHADER_STAGE_FRAGMENT`，未定义 `SHADER_STAGE_VERTEX` | 0 |
| 蓝 | 定义 `SHADER_API_METAL`，未定义 `SHADER_API_VULKAN` | Vulkan 为 0.5，其他 API 为 0 |

macOS 上的 Unity 6000.7.1f1 通过。日志标记如下。

```text
UNITY_PLATFORM_STAGE_CASE Metal vertex=255 fragment=255 api=255
UNITY_PLATFORM_STAGE_IMPORT_PASS 6000.7.1f1
```

该实测覆盖 Metal 的两个阶段。Vulkan 与其他 API 分支保留作非 Metal 对照和编辑器测试夹具。
