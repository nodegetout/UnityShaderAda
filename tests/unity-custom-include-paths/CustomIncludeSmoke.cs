using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class CustomIncludeSmoke
{
    public static void Run()
    {
        try
        {
            if (SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal || GraphicsSettings.currentRenderPipeline != null)
                throw new InvalidOperationException("This fixture requires the Built-in Render Pipeline and Metal.");
            Debug.Log("UNITY_CUSTOM_INCLUDE_PATHS_DEVICE " + Application.unityVersion + " " + SystemInfo.graphicsDeviceType);
            VerifyShader();
            Debug.Log("UNITY_CUSTOM_INCLUDE_PATHS_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static void VerifyShader()
    {
        const string path = "Assets/CustomIncludePaths.shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null)
            throw new InvalidOperationException("Unity did not import the custom include paths Shader.");
        if (shader.name != "Hidden/UnityShaderAda/CustomIncludePaths" ||
            !shader.isSupported || ShaderUtil.ShaderHasError(shader))
            throw new InvalidOperationException("The custom include paths Shader is unavailable: " + DescribeShader(shader));

        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            int pass = material.FindPass("CustomInclude");
            if (pass != 0)
                throw new InvalidOperationException("Expected CustomInclude to be the first pass.");
            ShaderUtil.CompilePass(material, pass, true);
            if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("CustomInclude failed to compile: " + DescribeShader(shader));

            Graphics.Blit(Texture2D.blackTexture, target, material, pass);
            RenderTexture.active = target;
            pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 actual = pixel.GetPixel(0, 0);
            if (!actual.Equals(new Color32(0, 255, 0, 255)))
                throw new InvalidOperationException("Unexpected CustomInclude center pixel: " + actual);
            Debug.Log("UNITY_CUSTOM_INCLUDE_PATHS_SHADER CustomInclude RGBA=0,255,0,255");
        }
        finally
        {
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(pixel);
            UnityEngine.Object.DestroyImmediate(material);
        }
    }
    private static string DescribeShader(Shader shader)
    {
        var details = new System.Collections.Generic.List<string> {
            "name=" + shader.name,
            "supported=" + shader.isSupported
        };
        foreach (var message in ShaderUtil.GetShaderMessages(shader))
            details.Add(message.severity + " " + message.platform + " " + message.file + ":" + message.line + ": " + message.message);
        return string.Join("\n", details);
    }
}
