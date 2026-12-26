# HLSL returned struct members

`ReturnMembers.shader` uses members of struct values returned by scalar, vector, and no-argument functions declared in `ReturnPayload.hlsl`. ReturnA covers a direct member and a nested member. ReturnB covers the second overload's distinct return type and the no-argument helper.

Run from the repository root with the installed Editor executable and its version.

```sh
node tests/unity-hlsl-return-members/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-hlsl-return-members/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
```

The runner imports the Shader and synchronously compiles both named passes in a temporary project. It requires both `UNITY_HLSL_RETURN_MEMBERS_CHECK` markers and a versioned `UNITY_HLSL_RETURN_MEMBERS_PASS` marker.
