# Unity HLSL member rename smoke test

Run the VS Code host fixture with a compiled extension and retain its temporary project.

```sh
project="$(mktemp -d)"
node tests/hlsl-member-refactor/run.cjs "$project"
```

The Unity runner reads the retained files and checks for the eight expected `surfaceTint` edits across three files. It copies those exact files into a new project, imports both shaders, and synchronously compiles TintA, TintB, and TintC.

```sh
node tests/unity-hlsl-member-refactor/run.cjs /path/to/Unity 6000.7.1f1 "$project"
node tests/unity-hlsl-member-refactor/run.cjs /path/to/Unity2022 2022.3.62f3 "$project" -noUpm
node tests/unity-hlsl-member-refactor/run.cjs /path/to/Unity7 7000.0.0b2 "$project"
```

The actual VS Code-saved fixture emitted all three `UNITY_HLSL_MEMBER_REFACTOR_CHECK` markers and a versioned `UNITY_HLSL_MEMBER_REFACTOR_PASS` marker in each tested Editor.
