using System;
using UnityEditor;
using UnityEngine;

public static class TagsFormatSmoke
{
    public static void Run()
    {
        try
        {
            const string path = "Assets/TagsFormat.shader";
            AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceSynchronousImport | ImportAssetOptions.ForceUpdate);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
            if (shader == null || shader.name != "Hidden/UnityShaderAda/TagsFormatSmoke")
                throw new InvalidOperationException("Expected fixture shader at " + path);

            var material = new Material(shader);
            try
            {
                RequireTag(material, "RenderType", "Opaque");
                RequireTag(material, "AdaTag", "SubShader Value");
                if (material.renderQueue != (int)UnityEngine.Rendering.RenderQueue.Geometry)
                    throw new InvalidOperationException("Unexpected render queue: " + material.renderQueue);

                int pass = material.FindPass("TagsSmoke");
                if (pass != 0)
                    throw new InvalidOperationException("Expected named TagsSmoke pass at index zero.");
                ShaderUtil.CompilePass(material, pass, true);
                if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                    throw new InvalidOperationException("TagsSmoke pass did not compile.");

                Debug.Log("UNITY_SHADERLAB_TAGS_PASS " + Application.unityVersion);
            }
            finally
            {
                UnityEngine.Object.DestroyImmediate(material);
            }

            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static void RequireTag(Material material, string name, string expected)
    {
        string actual = material.GetTag(name, false);
        if (actual != expected)
            throw new InvalidOperationException(name + " returned '" + actual + "', expected '" + expected + "'.");
    }
}
