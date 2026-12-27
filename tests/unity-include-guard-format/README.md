# Unity include-guard formatting verification

Export the real VS Code formatter output, then run the graphics-capable Unity editor.

~~~sh
output="$(mktemp -d)"
ADA_INCLUDE_GUARD_OUTPUT="$output" node tests/include-guard-format-host/run.cjs
ADA_INCLUDE_GUARD_FIXTURE="$output" node tests/unity-include-guard-format/run.cjs /path/to/Unity 6000.7.1f1
~~~

The runner requires both exported headers and checks that only leading indentation differs. A disposable Built-In Unity project compiles two shaders, each including its header twice. The shader reads both the material CBUFFER and the nested preprocessor branch. Both versions must render magenta with USE_ALT off and green with USE_ALT on. The runner retains the project and Editor log on failure.
