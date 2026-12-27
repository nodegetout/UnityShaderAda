# Unity shader symbol navigation fixtures

The Built-in Shader declares a Color property `_NavigationTint` and uses an embedded fragment entry. The Shader and Compute paths call the same helper in `NavigationShared.hlsl`, which uses a struct, field, and method.

The runner checks the Shader property's name, label, type, and default through Unity's imported metadata. It compiles the `Navigation` Pass and reads the default red pixel and the green pixel after Material assignment. It imports `NavigationKernel`, checks its thread group size, and reads value `23` from dispatch.

```sh
npm run compile
node tests/shader-symbol-navigation-host/run.cjs
node tests/unity-shader-symbol-navigation/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-shader-symbol-navigation/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-shader-symbol-navigation/run.cjs /path/to/Unity7 7000.0.0b2
```

The runner uses a temporary Built-in Metal project. VS Code navigation is tested separately.

Unity `2022.3.62f3`, `6000.7.1f1`, and `7000.0.0b2` all passed on Metal. Each reported the imported Color default `(1, 0, 0, 1)`, exact red and green center pixels, and Compute readback `23`.
