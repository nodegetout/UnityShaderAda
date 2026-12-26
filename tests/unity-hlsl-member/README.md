# Unity HLSL member paths

The runner copies `Fields.shader` and `VertexFields.hlsl` from the VS Code host fixture into a temporary Unity project. Pass A reads members through a nested struct, an array element, and an array field of a struct. Pass B uses a different pass-local struct member. The runner checks shader import and synchronous compilation of both named passes. The deliberately invalid `Rejected.hlsl` stays in the VS Code host fixture.

Run from the repository root with the installed Editor executable and its version.

```sh
node tests/unity-hlsl-member/run.cjs '/Applications/Unity/Hub/Editor/6000.7.1f1/Unity.app/Contents/MacOS/Unity' 6000.7.1f1
node tests/unity-hlsl-member/run.cjs '/Volumes/Workshop/Unity/2022.3.62f3/Unity.app/Contents/MacOS/Unity' 2022.3.62f3 -noUpm
node tests/unity-hlsl-member/run.cjs '/Applications/Unity/Hub/Editor/7000.0.0b2/Unity.app/Contents/MacOS/Unity' 7000.0.0b2
```

All three versions emitted `UNITY_HLSL_MEMBER_CHECK A`, `UNITY_HLSL_MEMBER_CHECK B`, and a versioned `UNITY_HLSL_MEMBER_PASS` marker for the expanded fixture.
