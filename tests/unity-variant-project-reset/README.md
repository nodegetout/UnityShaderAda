# Unity project variant reset fixtures

Resetting project preview contexts in VS Code leaves the Shader and Compute source unchanged. This native Metal fixture verifies the corresponding default and enabled Unity variants. The Shader and include are byte-identical to the Branch Lens fixtures. The two Compute kernels each keep their own sentinel while sharing the `RESET_FEATURE` variant group.

Run the checked-in fixtures or the flat export of the same three files from the VS Code host.

```sh
npm run compile
mkdir -p /tmp/ada-project-reset-output
ADA_PROJECT_RESET_OUTPUT=/tmp/ada-project-reset-output node tests/variant-project-reset-host/run.cjs
ADA_PROJECT_RESET_FIXTURE=/tmp/ada-project-reset-output node tests/unity-variant-project-reset/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-variant-project-reset/run.cjs /path/to/Unity 6000.7.1f1
ADA_PROJECT_RESET_FIXTURE=/path/to/export node tests/unity-variant-project-reset/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-variant-project-reset/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-variant-project-reset/run.cjs /path/to/Unity7 7000.0.0b2
```

The runner checks exported bytes, stages them in a temporary Built-in project, and verifies the following GPU results.

| Shader Pass | `FEATURE_ON` disabled | `FEATURE_ON` enabled |
| --- | --- | --- |
| LensA | `[0, 0, 255, 255]` | `[255, 255, 0, 255]` |
| LensB | `[255, 0, 255, 255]` | `[0, 255, 255, 255]` |

| Compute Kernel | `RESET_FEATURE` disabled | `RESET_FEATURE` enabled |
| --- | --- | --- |
| ResetFirst | `17` | `117` |
| ResetSecond | `29` | `129` |
