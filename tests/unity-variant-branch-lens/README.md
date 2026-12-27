# Unity variant branch lens

`VariantBranchLens.shader` contains LensA and LensB. Both have a local `FEATURE_ON` variant and include `BranchLensShared.hlsl`. The named markers identify the two direct branches of each Pass and the two branches of the shared include.

Run the originals or the flat export of both files used by the VS Code host. Set `ADA_BRANCH_LENS_OUTPUT` to an existing empty directory when running the host, then use that directory as `ADA_BRANCH_LENS_FIXTURE`.

```sh
npm run compile
mkdir -p /tmp/ada-branch-lens-output
ADA_BRANCH_LENS_OUTPUT=/tmp/ada-branch-lens-output node tests/variant-branch-lens-host/run.cjs
node tests/unity-variant-branch-lens/run.cjs /path/to/Unity 6000.7.1f1
ADA_BRANCH_LENS_FIXTURE=/tmp/ada-branch-lens-output node tests/unity-variant-branch-lens/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-variant-branch-lens/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
```

The runner requires byte-identical exports, uses a temporary Unity project, and verifies these exact center pixels after compiling and rendering each Pass with the Material keyword disabled and enabled.

| Pass | `FEATURE_ON` | RGBA |
| --- | --- | --- |
| LensA | Off | `[0, 0, 255, 255]` |
| LensA | On | `[255, 255, 0, 255]` |
| LensB | Off | `[255, 0, 255, 255]` |
| LensB | On | `[0, 255, 255, 255]` |
