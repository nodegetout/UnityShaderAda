# Unity compute kernel variants smoke test

Run with a compute-capable Unity editor.

~~~sh
tests/unity-compute-variants/run.sh /path/to/Unity 6000.7.1f1
~~~

The runner creates a disposable Built-In project and prints the project and editor log locations. It dispatches both kernels with FEATURE_ON disabled and enabled, and compares every output lane against the table. FirstKernel uses the bare KERNEL_A definition. SecondKernel uses the explicit KERNEL_B=2 definition. Outputs differ when the expected kernel macro is missing or leaks into the other kernel.

| Kernel | FEATURE_ON disabled | FEATURE_ON enabled |
| --- | ---: | ---: |
| FirstKernel | 1 | 11 |
| SecondKernel | 2 | 12 |

[Unity ComputeShader.EnableKeyword API](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/ComputeShader.EnableKeyword.html)
