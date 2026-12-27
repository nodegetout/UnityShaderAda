# Unity active-branch syntax diagnostics

The checked-in Shader contains a missing closing parenthesis in a preprocessor branch that the default profile excludes. The runner copies it to a temporary Built-in Metal project and derives a second asset by inserting one fixed macro definition and changing the Shader name.

The default profile must compile its Pass and render a green center pixel `[0, 255, 0, 255]`. The derived profile must report a Unity syntax error near the marked delimiter. Using independent Shader assets keeps the compiler results scoped to the selected profile. The fixture exercises syntax after compile-time preprocessing. In Unity `2022.3.62f3`, `6000.7.1f1` and `7000.0.0b2` on Metal the default profile rendered green and the active malformed profile reported an error at `BranchSyntaxMalformed.shader:18`.

```sh
npm run compile
node tests/variant-syntax-diagnostics-host/run.cjs
node tests/unity-variant-syntax-diagnostics/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-variant-syntax-diagnostics/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
```
