using System;
using UnityEditor;
using UnityEngine;

public static class ShaderNameSmoke
{
    private const string Original = "Hidden/UnityShaderAda/NameSource";
    private const string Renamed = "Hidden/UnityShaderAda/NameSourceRenamed";

    public static void Run()
    {
        try
        {
            Import("Assets/NameSource.shader");
            Import("Assets/Consumer.shader");
            var source = AssetDatabase.LoadAssetAtPath<Shader>("Assets/NameSource.shader");
            var consumer = AssetDatabase.LoadAssetAtPath<Shader>("Assets/Consumer.shader");
            if (source == null || (source.name != Original && source.name != Renamed))
                throw new InvalidOperationException("Shader name declaration did not import.");
            if (ShaderLookup.Resolve() != source)
                throw new InvalidOperationException("Shader.Find did not resolve to the expected source asset.");
            if (source.name == Renamed && Shader.Find(Original) != null)
                throw new InvalidOperationException("The old shader name still resolves after the rename.");
            if (consumer == null || ShaderUtil.ShaderHasError(consumer))
                throw new InvalidOperationException("The consumer shader failed to import.");

            var expectedPass = Environment.GetEnvironmentVariable("ADA_EXPECT_PASS_NAME") ?? "FORWARD";
            var material = new Material(consumer);
            try
            {
                var forward = material.FindPass(expectedPass);
                if (forward < 0)
                    throw new InvalidOperationException("UsePass did not expose the named source pass.");
                ShaderUtil.CompilePass(material, forward, true);
                if (!ShaderUtil.IsPassCompiled(material, forward) || ShaderUtil.ShaderHasError(consumer))
                    throw new InvalidOperationException("The imported pass did not compile.");
            }
            finally
            {
                UnityEngine.Object.DestroyImmediate(material);
            }

            Debug.Log("UNITY_SHADER_FIND_PASS " + source.name + " " + expectedPass);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static void Import(string path)
    {
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
    }
}
