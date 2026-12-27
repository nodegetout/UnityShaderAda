using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class PlatformReturnsSmoke
{
    public static void Run()
    {
        try
        {
            if (SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal)
                throw new Exception("The fixture requires the Metal Editor backend.");
            var shader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/PlatformReturns.shader");
            var compute = AssetDatabase.LoadAssetAtPath<ComputeShader>("Assets/PlatformReturns.compute");
            if (shader == null || compute == null) throw new Exception("Could not import platform return probes.");
            VerifyPixel(shader, false, 22);
            VerifyPixel(shader, true, 12);
            VerifyCompute(compute, "MetalProbe", 22);
            VerifyCompute(compute, "PortableProbe", 12);
            Debug.Log("ADA_PLATFORM_RETURNS Metal shader=22,12 compute=22,12");
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static void VerifyCompute(ComputeShader compute, string name, float expected)
    {
        var kernel = compute.FindKernel(name);
        using var output = new ComputeBuffer(1, sizeof(float));
        var values = new[] { -1f };
        output.SetData(values);
        compute.SetBuffer(kernel, "Result", output);
        compute.Dispatch(kernel, 1, 1, 1);
        output.GetData(values);
        if (values[0] != expected) throw new Exception($"{name} returned {values[0]} instead of {expected}.");
    }

    private static void VerifyPixel(Shader shader, bool portable, byte expected)
    {
        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var texture = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            if (portable) material.EnableKeyword("ADA_FORCE_PORTABLE");
            ShaderUtil.CompilePass(material, 0, true);
            if (ShaderUtil.ShaderHasError(shader)) throw new Exception("Could not compile shader return probe.");
            Graphics.Blit(Texture2D.blackTexture, target, material, 0);
            RenderTexture.active = target;
            texture.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 actual = texture.GetPixel(0, 0);
            if (actual.r != expected) throw new Exception($"portable={portable} rendered {actual.r} instead of {expected}.");
        }
        finally
        {
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(material);
            UnityEngine.Object.DestroyImmediate(texture);
        }
    }
}
