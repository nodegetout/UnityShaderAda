# Unity Shader 编译器宏 UNITY_VERSION

探针使用两级预处理宏，把 `UNITY_VERSION` 展开后的值拼入一个未声明的标识符。实际 Shader 编译器将该标识符写进诊断，Editor 测试脚本从诊断中读取唯一数字。Shader 编译报错是探针的预期结果。

本机 macOS arm64 / Metal 实测：

| Editor | 实际展开值 |
| --- | --- |
| Unity 2022.3.62f3 | `202239` |
| Unity 6000.7.1f1 | `60070001` |
| Unity 7000.0.0b2 | `70000000` |

```sh
tests/unity-version-macro/run.sh /Volumes/Workshop/Unity/2022.3.62f3/Unity.app/Contents/MacOS/Unity 2022.3.62f3 -noUpm
tests/unity-version-macro/run.sh /Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity 6000.7.1f1
tests/unity-version-macro/run.sh /Applications/Unity/Hub/Editor/7000.0.0b2/Unity.app/Contents/MacOS/Unity 7000.0.0b2
```

测试各自在新建的临时工程运行。2022 Editor 使用 Hub 登记的外置盘路径；夹具无外部包依赖，可关闭该安装中的包管理器。

版本族的其他输入按公开规则推导。旧格式为 `YYYYMP`，补丁号达到 9 后停止增长；Unity 6 按 `6MMMPPPP` 补齐位数，Unity 7 Beta 的实际探针确认同一结构。[Unity 宏文档](https://docs.unity.cn/6000.4/Documentation/Manual/shader-branching-unity-version.html) · [Unity 官方版本说明](https://discussions.unity.com/t/unity-6-new-naming-convention/942214)
