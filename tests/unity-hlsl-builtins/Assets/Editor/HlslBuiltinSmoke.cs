using System;
using System.Linq;
using UnityEditor;
using UnityEngine;

public static class HlslBuiltinSmoke
{
    public static void Run()
    {
        try
        {
            Check("BuiltinGood", false);
            Check("BuiltinFixed", false);
            Check("BuiltinShadow", false);
            Check("BuiltinBad", true);
            Debug.Log("UNITY_HLSL_BUILTINS_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static void Check(string name, bool expectArityError)
    {
        string path = "Assets/" + name + ".shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceSynchronousImport | ImportAssetOptions.ForceUpdate);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/" + name)
            throw new InvalidOperationException("Expected shader at " + path);

        var material = new Material(shader);
        try
        {
            int pass = material.FindPass("IntrinsicSmoke");
            if (pass < 0 && !expectArityError)
                throw new InvalidOperationException("Expected IntrinsicSmoke pass at " + path);
            if (pass >= 0)
                ShaderUtil.CompilePass(material, pass, true);

            if (expectArityError)
            {
                bool hasLerpError = ShaderUtil.GetShaderMessages(shader).Any(message =>
                    message.severity.ToString() == "Error" &&
                    message.message.IndexOf("lerp", StringComparison.OrdinalIgnoreCase) >= 0);
                if (!hasLerpError)
                    throw new InvalidOperationException("Expected a compiler error mentioning lerp at " + path);
            }
            else if (ShaderUtil.ShaderHasError(shader) || !ShaderUtil.IsPassCompiled(material, pass))
                throw new InvalidOperationException("Expected a compiled pass at " + path);

            Debug.Log("UNITY_HLSL_BUILTINS_CHECK " + name);
        }
        finally
        {
            UnityEngine.Object.DestroyImmediate(material);
        }
    }
}
