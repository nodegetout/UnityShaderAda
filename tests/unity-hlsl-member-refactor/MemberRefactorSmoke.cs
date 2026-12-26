using System;
using UnityEditor;
using UnityEngine;

public static class MemberRefactorSmoke
{
    public static void Run()
    {
        try
        {
            RequireCompiledPasses("FieldRefactorA", "TintA", "TintB");
            RequireCompiledPasses("FieldRefactorB", "TintC");
            Debug.Log("UNITY_HLSL_MEMBER_REFACTOR_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            EditorApplication.Exit(1);
        }
    }

    private static void RequireCompiledPasses(string name, params string[] passNames)
    {
        string path = "Assets/" + name + ".shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/" + name ||
            !shader.isSupported || ShaderUtil.ShaderHasError(shader))
            throw new InvalidOperationException("The renamed member shader failed to import: " + name);

        var material = new Material(shader);
        try
        {
            if (material.passCount != passNames.Length)
                throw new InvalidOperationException("Unexpected pass count for " + name);
            for (int index = 0; index < passNames.Length; index++)
            {
                string passName = passNames[index];
                int pass = material.FindPass(passName);
                if (pass != index)
                    throw new InvalidOperationException("Expected " + name + " pass " + passName + " at index " + index);

                ShaderUtil.CompilePass(material, pass, true);
                if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                    throw new InvalidOperationException("Renamed member shader pass failed to compile: " + passName);
                Debug.Log("UNITY_HLSL_MEMBER_REFACTOR_CHECK " + passName);
            }
        }
        finally
        {
            UnityEngine.Object.DestroyImmediate(material);
        }
    }
}
