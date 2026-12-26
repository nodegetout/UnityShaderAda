using System;
using UnityEditor;
using UnityEngine;

public static class UnusedAssignmentsSmoke
{
    public static void Run()
    {
        try
        {
            VerifyShader();
            VerifyCompute();
            Debug.Log("UNITY_HLSL_UNUSED_ASSIGNMENTS_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static void VerifyShader()
    {
        const string path = "Assets/UnusedAssignments.shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/HlslUnusedAssignments" ||
            !shader.isSupported || ShaderUtil.ShaderHasError(shader))
            throw new InvalidOperationException("The unused-assignments Shader failed to import.");

        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            int pass = material.FindPass("AssignmentA");
            if (pass != 0)
                throw new InvalidOperationException("Expected AssignmentA to be the first pass.");
            ShaderUtil.CompilePass(material, pass, true);
            if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("AssignmentA failed to compile.");

            Graphics.Blit(Texture2D.blackTexture, target, material, pass);
            RenderTexture.active = target;
            pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 actual = pixel.GetPixel(0, 0);
            if (!actual.Equals(new Color32(0, 255, 0, 255)))
                throw new InvalidOperationException("Unexpected AssignmentA center pixel: " + actual);
            Debug.Log("UNITY_HLSL_UNUSED_ASSIGNMENTS_SHADER AssignmentA RGBA=0,255,0,255");
        }
        finally
        {
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(pixel);
            UnityEngine.Object.DestroyImmediate(material);
        }
    }

    private static void VerifyCompute()
    {
        const string path = "Assets/UnusedAssignments.compute";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(path);
        if (shader == null || !SystemInfo.supportsComputeShaders || !shader.HasKernel("CSMain"))
            throw new InvalidOperationException("The unused-assignments test requires a compute-capable device and CSMain.");

        int kernel = shader.FindKernel("CSMain");
        var values = new[] { -1.0f, -1.0f };
        using (var buffer = new ComputeBuffer(values.Length, sizeof(float)))
        {
            buffer.SetData(values);
            shader.SetBuffer(kernel, "Output", buffer);
            shader.Dispatch(kernel, 1, 1, 1);
            buffer.GetData(values);
        }
        if (values[0] != 1.0f || values[1] != 0.5f)
            throw new InvalidOperationException("Unexpected CSMain output: " + values[0] + ", " + values[1]);
        Debug.Log("UNITY_HLSL_UNUSED_ASSIGNMENTS_COMPUTE CSMain values=1,0.5");
    }
}
