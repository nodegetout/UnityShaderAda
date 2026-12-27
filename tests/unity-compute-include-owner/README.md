# Computed includes across Unity Compute kernels

The runner imports the three assets into a temporary Built-in project and dispatches each kernel on Metal. Expected GPU readbacks distinguish the two kernel-local macro values and the fallback header.

| Kernel | Header selection | Readback |
| --- | --- | --- |
| `KernelA` | Quoted object macro selects `SharedOwner.hlsl` | 17 |
| `KernelB` | Stringification selects `SharedOwner.hlsl` | 29 |
| `KernelC` | Literal path selects `FallbackOwner.hlsl` | 5 |

The shared header requires an explicit owner value. The fallback kernel does not define one, so including the shared header in that context would fail compilation.

```sh
node tests/unity-compute-include-owner/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-compute-include-owner/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-compute-include-owner/run.cjs /path/to/Unity7 7000.0.0b2
```

Run the editor fixture to switch between two Kernel owners and a ShaderLab Pass from the shared header. It also verifies that direct kernel selection in the `.compute` document is independent.

```sh
npm run compile
node tests/compute-include-owner-host/run.cjs
ADA_UNITY_VERSION=2022.3.62f3 node tests/compute-include-owner-host/run.cjs
ADA_UNITY_VERSION=7000.0.0b2 node tests/compute-include-owner-host/run.cjs
```

Set `ADA_EXTENSION_ROOT` to the installation directory to test a VSIX.
