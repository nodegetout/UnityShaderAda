# HLSL unused assignments

The Shader and Compute fixtures call `InspectAssignments` from the shared include. An `if/else` overwrites the first initializer before the first read of `selected`. A later literal assignment is overwritten before the final read. The intervening assignment calls `Bump` with an `inout` argument, so removing it would alter the output.

Run the original fixture or pass the flat output directory from the VS Code quick-fix test.

```sh
node tests/unity-hlsl-unused-assignments/run.cjs /path/to/Unity 6000.7.1f1
ADA_UNUSED_ASSIGNMENTS_FIXTURE=/path/to/saved-output node tests/unity-hlsl-unused-assignments/run.cjs /path/to/Unity 6000.7.1f1
```

Saved-output mode checks the three files byte for byte. The expected changes are removal of the `selected` initializer while keeping its declaration and deletion of the `selected = 0.375;` line. The side-effecting call remains. Unity compiles `AssignmentA` and verifies its green center pixel `[0, 255, 0, 255]`. The `CSMain` dispatch exercises both paths and verifies buffer values `[1.0, 0.5]`.
