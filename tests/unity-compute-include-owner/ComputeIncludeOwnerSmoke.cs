using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class ComputeIncludeOwnerSmoke
{
    public static void Run()
    {
        try
        {
            if (SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal || GraphicsSettings.currentRenderPipeline != null)
                throw new InvalidOperationException("This Compute include owner test requires an Editor with Built-in and Metal.");
            Debug.Log("UNITY_COMPUTE_INCLUDE_OWNER_DEVICE " + Application.unityVersion + " " + SystemInfo.graphicsDeviceType);
            VerifyCompute();
            Debug.Log("UNITY_COMPUTE_INCLUDE_OWNER_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static void VerifyCompute()
    {
        const string path = "Assets/ComputeIncludeOwner.compute";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(path);
        if (shader == null || !SystemInfo.supportsComputeShaders)
            throw new InvalidOperationException("The Compute include owner fixture requires a compute-capable device.");
        VerifyKernel(shader, "KernelA", 17);
        VerifyKernel(shader, "KernelB", 29);
        VerifyKernel(shader, "KernelC", 5);
    }

    private static void VerifyKernel(ComputeShader shader, string name, uint expected)
    {
        int kernel = shader.FindKernel(name);
        var values = new[] { uint.MaxValue };
        using (var buffer = new ComputeBuffer(values.Length, sizeof(uint)))
        {
            buffer.SetData(values);
            shader.SetBuffer(kernel, "Output", buffer);
            shader.Dispatch(kernel, 1, 1, 1);
            buffer.GetData(values);
        }
        if (values[0] != expected)
            throw new InvalidOperationException("Unexpected " + name + " output: " + values[0] + ", expected " + expected);
        Debug.Log("UNITY_COMPUTE_INCLUDE_OWNER_CASE " + name +
            " value=" + values[0]);
    }
}
