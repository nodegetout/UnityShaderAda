using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class ComputedPassOwnerSmoke
{
    public static void Run()
    {
        try
        {
            if (SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal || GraphicsSettings.currentRenderPipeline != null)
                throw new InvalidOperationException("This computed include Pass ownership test requires an Editor with Built-in and Metal.");
            Debug.Log("UNITY_COMPUTED_PASS_OWNER_DEVICE " + Application.unityVersion + " " + SystemInfo.graphicsDeviceType);
            VerifyShader();
            Debug.Log("UNITY_COMPUTED_PASS_OWNER_PASS " + Application.unityVersion);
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
        const string path = "Assets/ComputedPassOwner.shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/ComputedPassOwner" ||
            !shader.isSupported || ShaderUtil.ShaderHasError(shader))
            throw new InvalidOperationException("The computed include Pass ownership Shader failed to import.");

        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            var keyword = shader.keywordSpace.FindKeyword("ROUTE_SHARED");
            if (!keyword.isValid)
                throw new InvalidOperationException("Missing ROUTE_SHARED local keyword.");
            foreach (string name in new[] { "ObjectOwner", "VariantOwner", "Independent" })
            {
                int pass = material.FindPass(name);
                if (pass < 0)
                    throw new InvalidOperationException("Missing named Pass " + name);
                foreach (bool enabled in new[] { false, true })
                {
                    if (enabled) material.EnableKeyword(keyword);
                    else material.DisableKeyword(keyword);
                    ShaderUtil.CompilePass(material, pass, true);
                    if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                        throw new InvalidOperationException("Could not compile Pass " + name);

                    Graphics.Blit(Texture2D.blackTexture, target, material, pass);
                    RenderTexture.active = target;
                    pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
                    Color32 actual = pixel.GetPixel(0, 0);
                    Debug.Log($"UNITY_COMPUTED_PASS_OWNER_CASE {name} ROUTE_SHARED={(enabled ? 1 : 0)}" +
                        $" RGBA={actual.r},{actual.g},{actual.b},{actual.a}");
                }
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
