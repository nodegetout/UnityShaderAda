using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class VariantPlatformSmoke
{
    public static void Run()
    {
        try
        {
            if (SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal)
                throw new InvalidOperationException("The platform macro smoke test requires a Metal graphics device.");

            const string path = "Assets/VariantPlatform.shader";
            AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceSynchronousImport | ImportAssetOptions.ForceUpdate);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
            if (shader == null || shader.name != "Hidden/UnityShaderAda/VariantPlatformSmoke")
                throw new InvalidOperationException("The platform macro fixture did not import.");

            var material = new Material(shader);
            var prior = RenderTexture.active;
            var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
            var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
            try
            {
                var pass = material.FindPass("PlatformStage");
                if (pass != 0)
                    throw new InvalidOperationException("The expected named pass did not import.");
                ShaderUtil.CompilePass(material, pass, true);
                if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                    throw new InvalidOperationException("The platform macro pass did not compile.");

                RenderTexture.active = target;
                GL.Clear(false, true, new Color(0.25f, 0.25f, 0.25f, 0.25f));
                Graphics.Blit(Texture2D.blackTexture, target, material, pass);
                RenderTexture.active = target;
                pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
                Color32 actual = pixel.GetPixel(0, 0);
                int desktop = DecodeBit(actual.r);
                int mobile = DecodeBit(actual.g);
                int fragment = DecodeBit(actual.b);
                int metal = DecodeBit(actual.a);
                Debug.Log("UNITY_VARIANT_PLATFORM_CASE api=" + SystemInfo.graphicsDeviceType +
                    " target=" + EditorUserBuildSettings.activeBuildTarget +
                    " SHADER_API_DESKTOP=" + desktop + " SHADER_API_MOBILE=" + mobile +
                    " SHADER_STAGE_FRAGMENT=" + fragment + " SHADER_API_METAL=" + metal);
            }
            finally
            {
                RenderTexture.active = prior;
                RenderTexture.ReleaseTemporary(target);
                UnityEngine.Object.DestroyImmediate(pixel);
                UnityEngine.Object.DestroyImmediate(material);
            }

            Debug.Log("UNITY_VARIANT_PLATFORM_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static int DecodeBit(byte component)
    {
        if (component == 0 || component == 255)
            return component / 255;
        throw new InvalidOperationException("Expected a binary macro probe channel, got " + component);
    }
}
