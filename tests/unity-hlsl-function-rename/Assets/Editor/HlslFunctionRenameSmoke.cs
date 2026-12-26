using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class HlslFunctionRenameSmoke
{
    public static void Run()
    {
        try
        {
            if (SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal)
                throw new InvalidOperationException("The function rename smoke test requires Metal.");

            Probe("ScalarConsumer", new Color32(255, 0, 0, 255));
            Probe("VectorConsumer", new Color32(0, 255, 0, 255));
            Probe("IndependentConsumer", new Color32(0, 0, 255, 255));
            Debug.Log("UNITY_HLSL_FUNCTION_RENAME_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    static void Probe(string name, Color32 expected)
    {
        string path = "Assets/" + name + ".shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceSynchronousImport | ImportAssetOptions.ForceUpdate);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/" + name)
            throw new InvalidOperationException("Shader failed to import: " + name);

        var prior = RenderTexture.active;
        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        try
        {
            var pass = material.FindPass("FunctionRename");
            if (pass != 0)
                throw new InvalidOperationException("Missing expected Pass: " + name);
            ShaderUtil.CompilePass(material, pass, true);
            if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("Shader failed to compile: " + name);

            Graphics.Blit(Texture2D.blackTexture, target, material, pass);
            RenderTexture.active = target;
            pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 actual = pixel.GetPixel(0, 0);
            if (!actual.Equals(expected))
                throw new InvalidOperationException(name + " returned " + actual + ", expected " + expected);
            Debug.Log("UNITY_HLSL_FUNCTION_RENAME_PIXEL " + name + "=" +
                      actual.r + "," + actual.g + "," + actual.b + "," + actual.a);
        }
        finally
        {
            RenderTexture.active = prior;
            RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(pixel);
            UnityEngine.Object.DestroyImmediate(material);
        }
    }
}
