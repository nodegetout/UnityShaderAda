using System;
using UnityEditor;
using UnityEditor.Build.Player;
using UnityEngine;

public static class ShaderFindSymbolSmoke
{
    public static void Run()
    {
        try
        {
            const string path = "Assets/SymbolTarget.shader";
            var expected = AssetDatabase.LoadAssetAtPath<Shader>(path);
            if (!expected) throw new InvalidOperationException("Test Shader asset did not import");
            AssertShader("local", Ada.ShaderLookup.Local(), expected);
            AssertShader("cross-file", Ada.ShaderLookup.CrossFile(), expected);
            AssertShader("cross-assembly", Ada.ShaderLookup.CrossAssembly(), expected);
            AssertShader("interpolation", Ada.ShaderLookup.Interpolation(), expected);
            AssertShader("constant-prefix", Ada.ShaderLookup.Literal(), expected);
            AssertShader("defined-branch", Ada.ShaderLookup.ActiveBranch(), expected);
            AssertShader("qualified-shadow", Ada.Scoped.Lookup.Qualified(), expected);
            if (Ada.ShaderLookup.Foreign() is not string || Ada.Scoped.Lookup.Shadow() is not string)
                throw new InvalidOperationException("Foreign Shader.Find should return a string");
            if (Ada.ShaderLookup.SharedNonShaderUse() != "Hidden/UnityShaderAda/SymbolTarget")
                throw new InvalidOperationException("Shared const has a non-shader consumer");
            var renameTarget = AssetDatabase.LoadAssetAtPath<Shader>("Assets/RenameTarget.shader");
            AssertShader("rename-concat", Ada.Scoped.RenameLookup.Literal(), renameTarget);
            AssertShader("rename-static-import", Ada.StaticImport.RenameLookup.Literal(), renameTarget);
            var settings = new ScriptCompilationSettings
            {
                target = BuildTarget.StandaloneOSX,
                group = BuildTargetGroup.Standalone,
            };
#if !UNITY_7000_0_OR_NEWER
            settings.options = ScriptCompilationOptions.DevelopmentBuild;
            var development = PlayerBuildInterface.CompilePlayerScripts(settings, "Library/AdaPlayerScriptsDevelopment");
            if (!System.Linq.Enumerable.Any(development.assemblies))
                throw new InvalidOperationException("Development Player script compilation produced no assemblies");
            settings.options = ScriptCompilationOptions.None;
#endif
            var player = PlayerBuildInterface.CompilePlayerScripts(settings, "Library/AdaPlayerScripts");
#if UNITY_7000_0_OR_NEWER
            if (!System.IO.File.Exists("Library/PlayerScriptAssemblies/Ada.ShaderLookup.dll"))
#else
            if (!System.Linq.Enumerable.Any(player.assemblies))
#endif
                throw new InvalidOperationException("Player script compilation produced no assemblies");
            Debug.Log("UNITY_SHADER_FIND_PLAYER_COMPILED");
            Debug.Log("UNITY_SHADER_FIND_SYMBOL_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            EditorApplication.Exit(1);
        }
    }

    private static void AssertShader(string input, Shader actual, Shader expected)
    {
        if (!expected || actual != expected) throw new InvalidOperationException("Shader.Find failed for " + input);
        Debug.Log("UNITY_SHADER_FIND_SYMBOL_CASE " + input + " " + actual.name);
    }
}
