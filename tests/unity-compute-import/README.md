# Unity Compute Shader 实机验收

在 macOS 的 Unity 6000.7.1f1 下创建临时工程并同步导入 `KernelSmoke.compute`。通过 `HasKernel` 找到两个 kernel，通过 `GetKernelThreadGroupSizes` 校验线程组，再分别 dispatch 一个线程组并同步读回缓冲区。两个 kernel 分别验证各自的 `#pragma kernel` 行尾宏。

```sh
tests/unity-compute-import/run.sh \
  /Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity \
  6000.7.1f1
```

| Kernel | 线程组 | Metal 读回 |
| --- | --- | --- |
| `FirstKernel` | 1 × 1 × 1 | `17` |
| `SecondKernel` | 2 × 1 × 1 | `29, 29` |

Unity 退出码为 0，日志包含 `UNITY_COMPUTE_SMOKE_PASS 6000.7.1f1`。此记录覆盖一个 macOS Metal 环境里的这两个 kernel。
