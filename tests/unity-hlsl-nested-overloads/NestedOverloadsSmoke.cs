using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class NestedOverloadsSmoke
{
    private const string Marker = "UNITY_NESTED_OVERLOADS_";

    public static void Run()
    {
        try
        {
            if (GraphicsSettings.currentRenderPipeline != null ||
                SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal ||
                !SystemInfo.supportsComputeShaders)
                throw new InvalidOperationException("This fixture requires Built-in and Metal with Compute support.");

            Debug.Log($"{Marker}DEVICE {Application.unityVersion} {SystemInfo.graphicsDeviceType}");
            VerifyShader();
            VerifyCompute();
            ObserveAmbiguity("AmbiguousInner");
            ObserveAmbiguity("AmbiguousOuter");
            EditorApplication.Exit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            EditorApplication.Exit(1);
        }
    }

    private static T LoadAsset<T>(string path) where T : UnityEngine.Object
    {
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var asset = AssetDatabase.LoadAssetAtPath<T>(path);
        if (asset == null)
            throw new InvalidOperationException($"Could not load {path}.");
        return asset;
    }

    private static void VerifyShader()
    {
        var shader = LoadAsset<Shader>("Assets/NestedOverloads.shader");
        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            ShaderUtil.CompilePass(material, 0, true);
            if (!shader.isSupported || ShaderUtil.ShaderHasError(shader) || !ShaderUtil.IsPassCompiled(material, 0))
                throw new InvalidOperationException("Could not compile the nested overload ShaderLab pass.");

            Graphics.Blit(Texture2D.blackTexture, target, material, 0);
            RenderTexture.active = target;
            pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 result = pixel.GetPixel(0, 0);
            Debug.Log($"{Marker}SHADER {result.r},{result.g},{result.b},{result.a}");
        }
        finally
        {
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(material);
            UnityEngine.Object.DestroyImmediate(pixel);
        }
    }

    private static void VerifyCompute()
    {
        var shader = LoadAsset<ComputeShader>("Assets/NestedOverloads.compute");
        var values = Dispatch(shader);
        Debug.Log(FormattableString.Invariant($"{Marker}COMPUTE {values[0]},{values[1]},{values[2]}"));
    }

    private static float[] Dispatch(ComputeShader shader)
    {
        int kernel = shader.FindKernel("ObserveNested");
        var values = new[] { -1f, -1f, -1f };
        using var buffer = new ComputeBuffer(values.Length, sizeof(float));
        buffer.SetData(values);
        shader.SetBuffer(kernel, "Output", buffer);
        shader.Dispatch(kernel, 1, 1, 1);
        buffer.GetData(values);
        return values;
    }

    private static void ObserveAmbiguity(string name)
    {
        string shaderPath = $"Assets/{name}.shader";
        var shader = LoadAsset<Shader>(shaderPath);
        var material = new Material(shader);
        try
        {
            if (material.passCount > 0)
                ShaderUtil.CompilePass(material, 0, true);
            ReportErrors(shaderPath, ShaderUtil.GetShaderMessages(shader));
        }
        finally
        {
            UnityEngine.Object.DestroyImmediate(material);
        }

        string computePath = $"Assets/{name}.compute";
        var compute = LoadAsset<ComputeShader>(computePath);
        var messages = ShaderUtil.GetComputeShaderMessages(compute);
        if (messages.Length == 0)
        {
            try
            {
                Dispatch(compute);
            }
            catch (Exception error)
            {
                Debug.Log($"Negative Compute dispatch for {computePath}: {error.Message}");
            }
            messages = ShaderUtil.GetComputeShaderMessages(compute);
        }
        ReportErrors(computePath, messages);
    }

    private static void ReportErrors(string asset, ShaderMessage[] messages)
    {
        foreach (var message in messages)
        {
            if (message.severity == UnityEditor.Rendering.ShaderCompilerMessageSeverity.Error)
            {
                string diagnostic = message.message.Replace('\r', ' ').Replace('\n', ' ');
                Debug.Log($"{Marker}COMPILER {asset} {message.severity} {message.platform} {message.file}:{message.line} {diagnostic}");
            }
        }
    }
}
