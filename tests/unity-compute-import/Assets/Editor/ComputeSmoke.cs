using System;
using UnityEditor;
using UnityEngine;

public static class ComputeSmoke
{
    public static void Run()
    {
        try
        {
            const string assetPath = "Assets/KernelSmoke.compute";
            AssetDatabase.ImportAsset(assetPath, ImportAssetOptions.ForceSynchronousImport | ImportAssetOptions.ForceUpdate);
            var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(assetPath);
            if (shader == null || !SystemInfo.supportsComputeShaders)
                throw new InvalidOperationException("A Compute Shader asset and a compute-capable graphics device are required.");

            Verify(shader, "FirstKernel", 1, 17);
            Verify(shader, "SecondKernel", 2, 29);
            Debug.Log("UNITY_COMPUTE_SMOKE_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    static void Verify(ComputeShader shader, string name, uint threadCount, uint expected)
    {
        if (!shader.HasKernel(name))
            throw new InvalidOperationException("Missing compute kernel " + name);

        var kernel = shader.FindKernel(name);
        shader.GetKernelThreadGroupSizes(kernel, out var x, out var y, out var z);
        if (x != threadCount || y != 1 || z != 1)
            throw new InvalidOperationException("Unexpected thread group dimensions for " + name);

        var values = new uint[threadCount];
        using (var buffer = new ComputeBuffer(values.Length, sizeof(uint)))
        {
            buffer.SetData(values);
            shader.SetBuffer(kernel, "Output", buffer);
            shader.Dispatch(kernel, 1, 1, 1);
            buffer.GetData(values);
        }
        foreach (var value in values)
            if (value != expected)
                throw new InvalidOperationException(name + " returned " + value + " instead of " + expected);

        Debug.Log(name + " " + x + "x" + y + "x" + z + " readback " + expected +
                  " on " + SystemInfo.graphicsDeviceType);
    }
}
