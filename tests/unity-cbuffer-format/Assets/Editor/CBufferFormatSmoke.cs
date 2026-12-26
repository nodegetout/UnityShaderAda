using System;
using UnityEditor;
using UnityEngine;

public static class CBufferFormatSmoke
{
    public static void Run()
    {
        try
        {
            const string path = "Assets/CBufferFormat.shader";
            AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceSynchronousImport | ImportAssetOptions.ForceUpdate);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
            if (shader == null || shader.name != "Hidden/UnityShaderAda/CBufferFormatSmoke")
                throw new InvalidOperationException("Missing CBUFFER shader fixture.");

            var material = new Material(shader);
            var previous = RenderTexture.active;
            var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
            var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
            try
            {
                int pass = material.FindPass("CBufferSmoke");
                if (pass != 0)
                    throw new InvalidOperationException("The named CBUFFER smoke pass did not import.");
                ShaderUtil.CompilePass(material, pass, true);
                if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                    throw new InvalidOperationException("The formatted CBUFFER smoke pass did not compile.");

                material.SetColor("_Tint", Color.magenta);
                Graphics.Blit(Texture2D.blackTexture, target, material, pass);
                RenderTexture.active = target;
                pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
                Color32 actual = pixel.GetPixel(0, 0);
                var expected = new Color32(255, 0, 255, 255);
                if (!actual.Equals(expected))
                    throw new InvalidOperationException("Unexpected CBUFFER material color: " + actual);
                Debug.Log("UNITY_CBUFFER_FORMAT_RGBA " + actual.r + "," + actual.g + "," + actual.b + "," + actual.a);
            }
            finally
            {
                RenderTexture.active = previous;
                RenderTexture.ReleaseTemporary(target);
                UnityEngine.Object.DestroyImmediate(pixel);
                UnityEngine.Object.DestroyImmediate(material);
            }

            Debug.Log("UNITY_CBUFFER_FORMAT_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }
}
