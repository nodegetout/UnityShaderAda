# Unity CBUFFER formatting smoke test

Build the extension, then run the isolated VS Code and Unity acceptance test.

~~~sh
node tests/unity-cbuffer-format/run.cjs /path/to/Unity
~~~

Set ADA_EXTENSION_ROOT for an alternate built extension, VSCODE_EXECUTABLE for an alternate VS Code executable, or UNITY_EDITOR_VERSION for a Unity version other than 6000.7.1f1.

The host test verifies that default formatting keeps the fixture unchanged and opt-in formatting indents only the CBUFFER body. It saves the formatted shader in a disposable Built-In project. Unity compiles the shader, assigns magenta to the _Tint buffer member through a material, draws to a render texture, and checks that GPU readback is RGBA (255, 0, 255, 255). The test needs a graphics-capable Unity editor.
