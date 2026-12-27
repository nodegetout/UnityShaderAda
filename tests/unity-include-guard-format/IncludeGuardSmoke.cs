using System;
using UnityEditor;
using UnityEngine;

public static class IncludeGuardSmoke
{
    public static void Run()
    {
        try
        {
            Check("IncludeGuardOriginal");
            Check("IncludeGuardFormatted");
            Debug.Log("UNITY_INCLUDE_GUARD_FORMAT_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static void Check(string name)
    {
        string path = "Assets/" + name + ".shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceSynchronousImport | ImportAssetOptions.ForceUpdate);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/" + name)
            throw new InvalidOperationException("Missing fixture shader " + path);

        var material = new Material(shader);
        var previous = RenderTexture.active;
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        try
        {
            int pass = material.FindPass("IncludeGuard");
            if (pass != 0)
                throw new InvalidOperationException("Missing IncludeGuard pass in " + name);

            material.SetColor("_Tint", Color.magenta);
            foreach (bool alternative in new[] { false, true })
            {
                if (alternative)
                    material.EnableKeyword("USE_ALT");
                else
                    material.DisableKeyword("USE_ALT");

                ShaderUtil.CompilePass(material, pass, true);
                if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                    throw new InvalidOperationException("Shader pass did not compile in " + name);

                Graphics.Blit(Texture2D.blackTexture, target, material, pass);
                RenderTexture.active = target;
                pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
                Color32 actual = pixel.GetPixel(0, 0);
                var expected = alternative ? new Color32(0, 255, 0, 255) : new Color32(255, 0, 255, 255);
                if (!actual.Equals(expected))
                    throw new InvalidOperationException(name + " returned " + actual + ", expected " + expected);
                Debug.Log("UNITY_INCLUDE_GUARD_FORMAT_CASE " + name + " USE_ALT=" + (alternative ? "1" : "0") +
                    " RGBA=" + actual.r + "," + actual.g + "," + actual.b + "," + actual.a);
            }
        }
        finally
        {
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(pixel);
            UnityEngine.Object.DestroyImmediate(material);
        }
    }
}
