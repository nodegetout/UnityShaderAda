using System;
using UnityEditor;
using UnityEngine;

public static class ComputeVariantSmoke
{
    public static void Run()
    {
        try
        {
            const string assetPath = "Assets/KernelVariants.compute";
            AssetDatabase.ImportAsset(assetPath, ImportAssetOptions.ForceSynchronousImport | ImportAssetOptions.ForceUpdate);
            var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(assetPath);
            if (shader == null || !SystemInfo.supportsComputeShaders)
                throw new InvalidOperationException("A compute shader and compute-capable graphics device are required.");

            foreach (bool enabled in new[] { false, true })
            {
                if (enabled)
                    shader.EnableKeyword("FEATURE_ON");
                else
                    shader.DisableKeyword("FEATURE_ON");

                Verify(shader, "FirstKernel", 1, enabled, enabled ? 11u : 1u);
                Verify(shader, "SecondKernel", 2, enabled, enabled ? 12u : 2u);
            }
            Debug.Log("UNITY_COMPUTE_VARIANT_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static void Verify(ComputeShader shader, string name, uint threads, bool enabled, uint expected)
    {
        if (!shader.HasKernel(name))
            throw new InvalidOperationException("Missing compute kernel " + name);

        int kernel = shader.FindKernel(name);
        shader.GetKernelThreadGroupSizes(kernel, out uint x, out uint y, out uint z);
        if (x != threads || y != 1 || z != 1)
            throw new InvalidOperationException("Unexpected thread group dimensions for " + name);

        var values = new uint[threads];
        using (var buffer = new ComputeBuffer(values.Length, sizeof(uint)))
        {
            buffer.SetData(values);
            shader.SetBuffer(kernel, "Output", buffer);
            shader.Dispatch(kernel, 1, 1, 1);
            buffer.GetData(values);
        }
        foreach (uint value in values)
        {
            if (value != expected)
                throw new InvalidOperationException(name + " returned " + value + " instead of " + expected);
        }

        Debug.Log("UNITY_COMPUTE_VARIANT_CASE " + name + " FEATURE_ON=" + (enabled ? "1" : "0") +
            " VALUE=" + values[0] + " API=" + SystemInfo.graphicsDeviceType);
    }
}
