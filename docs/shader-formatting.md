# Shader formatting and EditorConfig

Format Document and Format Selection use the `.editorconfig` rules that match the current ShaderLab, Compute, or HLSL file. A nearer `.editorconfig` or a later matching section can override inherited rules. Use `root = true` to stop at a project directory and `unset` to clear an inherited value.

```ini
root = true

[*.{shader,compute,hlsl,hlsli,hlslinc,cginc}]
indent_style = space
indent_size = 4
end_of_line = lf
trim_trailing_whitespace = true
insert_final_newline = true
unity_shader_ada_brace_style = allman
unity_shader_ada_space_around_assignment = true

[Assets/ThirdParty/**.hlsl]
unity_shader_ada_brace_style = unset
unity_shader_ada_space_around_assignment = unset
```

Explicit applicable VS Code settings take precedence over matching `.editorconfig` values. Without a matching indentation rule, formatting uses the indentation supplied by the editor. The `files.eol`, `files.insertFinalNewline`, and `files.trimTrailingWhitespace` settings can also override the corresponding EditorConfig properties. LF and CRLF conversion and terminal newline changes apply during Format Document. Format Selection applies changes to fully selected lines.

| EditorConfig property | VS Code `unityShaderAda.formatting` setting | Values |
| --- | --- | --- |
| `unity_shader_ada_brace_style` | `braceStyle` | `preserve`, `allman`, `attach` |
| `unity_shader_ada_preprocessor_style` | `preprocessorStyle` | `hierarchy`, `followCode`, `flushLeft`, `preservePreprocessor` |
| `unity_shader_ada_tags_single_line` | `tagsSingleLine` | `true`, `false` |
| `unity_shader_ada_indent_cbuffer` | `indentCbuffer` | `true`, `false` |
| `unity_shader_ada_indent_include_guard` | `indentIncludeGuard` | `true`, `false` |
| `unity_shader_ada_space_around_assignment` | `spaceAroundAssignment` | `true`, `false` |

`attach` joins a standalone opening brace to a recognized declaration or control statement on the preceding line. Assignment spacing applies to HLSL assignments outside parentheses and brackets. The formatter retains macro continuation lines and preserves the contents of literals and comments.
