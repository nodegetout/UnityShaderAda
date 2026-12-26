using System;
using UnityEditor;
using UnityEngine;

public static class MethodFieldsSmoke
{
    public static void Run()
    {
        try
        {
            const string path = "Assets/MethodFields.shader";
            AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
            if (shader == null || shader.name != "Hidden/UnityShaderAda/HlslMethodFields" ||
                !shader.isSupported || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("The expected method-field shader did not import successfully.");

            var material = new Material(shader);
            try
            {
                if (material.passCount != 2)
                    throw new InvalidOperationException("Expected the method-field shader to contain exactly two passes.");
                RequireCompiledPass(material, "MethodA", 0);
                RequireCompiledPass(material, "MethodB", 1);
                Debug.Log("UNITY_HLSL_METHOD_FIELDS_PASS " + Application.unityVersion);
            }
            finally
            {
                UnityEngine.Object.DestroyImmediate(material);
            }

            EditorApplication.Exit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            EditorApplication.Exit(1);
        }
    }

    private static void RequireCompiledPass(Material material, string name, int index)
    {
        int pass = material.FindPass(name);
        if (pass != index)
            throw new InvalidOperationException("Expected pass " + name + " at index " + index);
        ShaderUtil.CompilePass(material, pass, true);
        if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(material.shader))
            throw new InvalidOperationException("Method-field shader pass failed to compile: " + name);
        Debug.Log("UNITY_HLSL_METHOD_FIELDS_CHECK " + name);
    }
}
