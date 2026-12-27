using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class HlslDocGenerationSmoke
{
    public static void Run()
    {
        try
        {
            if (SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal || GraphicsSettings.currentRenderPipeline != null)
                throw new InvalidOperationException("Expected Built-in Render Pipeline on Metal.");

            var shader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/GeneratedDocs.shader");
            if (shader == null || !shader.isSupported)
                throw new InvalidOperationException("Expected the documentation Shader asset.");
            VerifyPixel(shader);
            Debug.Log("UNITY_HLSL_DOC_GENERATION_PASS " + Application.unityVersion + " Metal");
            EditorApplication.Exit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            EditorApplication.Exit(1);
        }
    }

    private static void VerifyPixel(Shader shader)
    {
        var material = new Material(shader);
        var mesh = new Mesh
        {
            vertices = new[] { new Vector3(-1, -1, 0), new Vector3(-1, 3, 0), new Vector3(3, -1, 0) },
            triangles = new[] { 0, 1, 2, 2, 1, 0 }
        };
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            ShaderUtil.CompilePass(material, 0, true);
            if (!ShaderUtil.IsPassCompiled(material, 0) || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("The documentation Shader failed to compile.");

            RenderTexture.active = target;
            GL.Clear(false, true, Color.clear);
            if (!material.SetPass(0))
                throw new InvalidOperationException("Could not select the documentation Pass.");
            Graphics.DrawMeshNow(mesh, Matrix4x4.identity);
            pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 actual = pixel.GetPixel(0, 0);
            Debug.Log($"UNITY_HLSL_DOC_GENERATION_PIXEL {actual.r},{actual.g},{actual.b},{actual.a}");
        }
        finally
        {
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(pixel);
            UnityEngine.Object.DestroyImmediate(mesh);
            UnityEngine.Object.DestroyImmediate(material);
        }
    }
}
