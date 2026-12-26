# Unity ShaderLab Tags formatting smoke test

Build the extension, then supply the Unity executable to the runner. It defaults to Unity 6000.7.1f1. Set UNITY_EDITOR_VERSION for another version, ADA_EXTENSION_ROOT for an alternate built extension, or VSCODE_EXECUTABLE for an alternate VS Code executable.

~~~sh
node tests/unity-shaderlab-tags/run.cjs /path/to/Unity
~~~

VS Code opens a temporary Built-In project with an isolated extension profile, enables Tags single-line formatting, and saves the formatted shader there. Unity reimports that shader, checks the expected SubShader tags and material queue, finds the named pass, and verifies it compiles. The Unity phase needs a graphics device. On failure the runner retains the project and editor log and reports their location.
