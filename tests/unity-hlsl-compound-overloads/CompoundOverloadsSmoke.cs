using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class CompoundOverloadsSmoke
{
    public static void Run()
    {
        try
        {
            if (GraphicsSettings.currentRenderPipeline != null || SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal)
                throw new InvalidOperationException("This compound overload fixture requires Built-in and Metal.");

            Debug.Log($"UNITY_COMPOUND_OVERLOADS_DEVICE {Application.unityVersion} {SystemInfo.graphicsDeviceType}");
            VerifyCompute();
            VerifyShader();
            EditorApplication.Exit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            EditorApplication.Exit(1);
        }
    }

    private static void VerifyCompute()
    {
        var compute = AssetDatabase.LoadAssetAtPath<ComputeShader>("Assets/ExpressionAcceptance.compute");
        if (compute == null || !SystemInfo.supportsComputeShaders)
            throw new InvalidOperationException("Could not load the compound overload compute fixture on this device.");

        using var buffer = new ComputeBuffer(1, sizeof(float));
        int kernel = compute.FindKernel("CompareExpression");
        var values = new[] { -1f };
        buffer.SetData(values);
        compute.SetBuffer(kernel, "Output", buffer);
        compute.Dispatch(kernel, 1, 1, 1);
        buffer.GetData(values);
        if (values[0] != 143f)
            throw new InvalidOperationException($"Unexpected Compute result: {values[0]}");
        Debug.Log($"UNITY_COMPOUND_OVERLOADS_COMPUTE {values[0]}");
    }

    private static void VerifyShader()
    {
        var shader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/ExpressionAcceptance.shader");
        if (shader == null || !shader.isSupported)
            throw new InvalidOperationException("Could not load the compound overload ShaderLab fixture on this device.");

        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var texture = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            ShaderUtil.CompilePass(material, 0, true);
            if (ShaderUtil.ShaderHasError(shader) || !ShaderUtil.IsPassCompiled(material, 0))
                throw new InvalidOperationException("Could not compile the compound overload ShaderLab pass.");

            Graphics.Blit(Texture2D.blackTexture, target, material, 0);
            RenderTexture.active = target;
            texture.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 result = texture.GetPixel(0, 0);
            if (result.r != 143 || result.g != 0 || result.b != 0 || result.a != 255)
                throw new InvalidOperationException($"Unexpected ShaderLab result: {result}");
            Debug.Log($"UNITY_COMPOUND_OVERLOADS_SHADER {result.r}");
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
