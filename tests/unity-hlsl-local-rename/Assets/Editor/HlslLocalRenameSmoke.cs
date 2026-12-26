using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class HlslLocalRenameSmoke
{
    public static void Run()
    {
        try
        {
            if (SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal)
                throw new InvalidOperationException("The HLSL local rename smoke test requires a Metal graphics device.");

            const string path = "Assets/HlslLocalRename.shader";
            AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceSynchronousImport | ImportAssetOptions.ForceUpdate);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
            if (shader == null || shader.name != "Hidden/UnityShaderAda/HlslLocalRenameSmoke")
                throw new InvalidOperationException("The HLSL local rename fixture did not import.");

            var material = new Material(shader);
            var prior = RenderTexture.active;
            var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
            var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
            try
            {
                var pass = material.FindPass("LocalRename");
                if (pass != 0)
                    throw new InvalidOperationException("The expected named pass did not import.");
                ShaderUtil.CompilePass(material, pass, true);
                if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                    throw new InvalidOperationException("The HLSL local rename pass did not compile.");

                Graphics.Blit(Texture2D.blackTexture, target, material, pass);
                RenderTexture.active = target;
                pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
                Color32 actual = pixel.GetPixel(0, 0);
                var expected = new Color32(255, 0, 255, 255);
                if (!actual.Equals(expected))
                    throw new InvalidOperationException("Unexpected GPU pixel: " + actual + ", expected " + expected);

                Debug.Log("UNITY_HLSL_LOCAL_RENAME_PIXEL " + actual.r + "," + actual.g + "," + actual.b + "," + actual.a);
            }
            finally
            {
                RenderTexture.active = prior;
                RenderTexture.ReleaseTemporary(target);
                UnityEngine.Object.DestroyImmediate(pixel);
                UnityEngine.Object.DestroyImmediate(material);
            }

            Debug.Log("UNITY_HLSL_LOCAL_RENAME_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }
}
