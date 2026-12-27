using System;
using System.Reflection;
using UnityEditor;
using UnityEngine;

public static class ConcatShaderFindSmoke
{
    public static void Run()
    {
        try
        {
            Verify(BeforeLookup.Find(), "ConcatBefore");
            Verify(AfterLookup.Find(), "ConcatAfter");
            if (AssetDatabase.LoadAssetAtPath<Shader>("Assets/NameSource.shader") != null)
                VerifyHostLookups();
            Debug.Log("UNITY_CONCAT_SHADER_FIND_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            EditorApplication.Exit(1);
        }
    }

    private static void VerifyHostLookups()
    {
        const string path = "Assets/NameSource.shader";
        const string name = "Hidden/UnityShaderLab/ConcatAfter";
        var expected = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (expected == null || expected.name != name)
            throw new InvalidOperationException("Expected VS Code's renamed Shader asset.");
        var type = typeof(ConcatShaderFindSmoke).Assembly.GetType("ShaderLookup", true);
        foreach (string method in new[] { "First", "Second" })
        {
            var lookup = type.GetMethod(method, BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic);
            if (lookup == null || !(lookup.Invoke(null, null) is Shader actual) || actual != expected)
                throw new InvalidOperationException("VS Code's renamed lookup did not return the Shader: " + method);
            Debug.Log($"UNITY_CONCAT_SHADER_FIND_HOST {method} {actual.name} {AssetDatabase.GetAssetPath(actual)}");
        }
    }

    private static void Verify(Shader actual, string file)
    {
        string path = $"Assets/{file}.shader";
        var expected = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (expected == null || actual != expected || actual.name != "Hidden/UnityShaderAda/" + file)
            throw new InvalidOperationException("Shader.Find did not return " + path);
        Debug.Log($"UNITY_CONCAT_SHADER_FIND_CASE {actual.name} {AssetDatabase.GetAssetPath(actual)}");
    }
}
