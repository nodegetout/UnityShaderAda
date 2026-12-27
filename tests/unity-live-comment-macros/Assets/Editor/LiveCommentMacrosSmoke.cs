using System;
using System.IO;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class LiveCommentMacrosSmoke
{
    public static void Run()
    {
        try
        {
            if (SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal || GraphicsSettings.currentRenderPipeline != null)
                throw new InvalidOperationException("This Live Testing comment macro test requires an Editor with Built-in and Metal.");
            Debug.Log("UNITY_LIVE_COMMENT_MACROS_DEVICE " + Application.unityVersion + " " + SystemInfo.graphicsDeviceType);
            VerifyShader("original");
            VerifyCompute("original");

            foreach (string file in new[] { "LiveCommentMacros.hlsl", "LiveCommentMacros.shader", "LiveCommentMacros.compute" })
            {
                string injected = Path.Combine(Application.dataPath, "../Injected", file);
                File.Copy(injected, Path.Combine(Application.dataPath, file), true);
            }
            AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);
            VerifyShader("injected");
            VerifyCompute("injected");
            Debug.Log("UNITY_LIVE_COMMENT_MACROS_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static void VerifyShader(string scenario)
    {
        const string path = "Assets/LiveCommentMacros.shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/LiveCommentMacros" ||
            !shader.isSupported || ShaderUtil.ShaderHasError(shader))
            throw new InvalidOperationException("The Live Testing comment macro Shader failed to import.");

        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            foreach (string name in new[] { "LiveA", "LiveB" })
            {
                int pass = material.FindPass(name);
                if (pass < 0)
                    throw new InvalidOperationException("Missing named Pass " + name);
                ShaderUtil.CompilePass(material, pass, true);
                if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                    throw new InvalidOperationException("Could not compile Pass " + name);

                Graphics.Blit(Texture2D.blackTexture, target, material, pass);
                RenderTexture.active = target;
                pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
                Color32 actual = pixel.GetPixel(0, 0);
                Debug.Log($"UNITY_LIVE_COMMENT_MACROS_SHADER {scenario} {name} RGBA={actual.r},{actual.g},{actual.b},{actual.a}");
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
    private static void VerifyCompute(string scenario)
    {
        const string path = "Assets/LiveCommentMacros.compute";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(path);
        if (shader == null || !SystemInfo.supportsComputeShaders)
            throw new InvalidOperationException("Expected the Compute asset and a compute-capable device.");

        ReadKernel(shader, scenario, "LiveKernelA");
        ReadKernel(shader, scenario, "LiveKernelB");
    }

    private static void ReadKernel(ComputeShader shader, string scenario, string name)
    {
        int kernel = shader.FindKernel(name);
        var values = new[] { uint.MaxValue };
        using (var buffer = new ComputeBuffer(1, sizeof(uint)))
        {
            buffer.SetData(values);
            shader.SetBuffer(kernel, "Output", buffer);
            shader.Dispatch(kernel, 1, 1, 1);
            buffer.GetData(values);
        }
        Debug.Log($"UNITY_LIVE_COMMENT_MACROS_COMPUTE {scenario} {name} value={values[0]}");
    }
}
