# HLSL namespaces, typedefs, and enums in Unity

The runner creates one Shader per syntax case in a temporary Built-in project. It uses an `HLSLPROGRAM` target 4.5 vertex/fragment Pass and records actual Metal compiler messages or a green GPU pixel. Each case is imported independently.

```sh
node tests/unity-hlsl-named-types/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-hlsl-named-types/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-hlsl-named-types/run.cjs /path/to/Unity7 7000.0.0b2
```

All three listed Editors produced the same results.

| Syntax | Metal result |
| --- | --- |
| Qualified global, struct, and function defined inside a namespace | Compiles and renders |
| Typedef of a struct or of a namespace-qualified struct | Compiles and renders |
| Plain enum, with bare or qualified enumerator use | Error at `enum` |
| `enum class` or `enum struct` | Error at `enum` |
| `namespace Alternate = TintSpace;` | Error at `=` |
| `using PayloadAlias = Payload;` | Error at `using` |

The runner checks actual error severity and token in the compiler messages. The Shader API can report a Pass as compiled even when it has emitted a syntax error. Successful cases require a green pixel and no reported errors. The results describe these Unity Metal editor compilation profiles.
