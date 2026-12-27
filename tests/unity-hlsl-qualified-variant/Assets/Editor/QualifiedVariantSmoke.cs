using System;
using System.IO;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering;

public static class QualifiedVariantSmoke
{
    public static void Run()
    {
        try
        {
            if (GraphicsSettings.currentRenderPipeline != null || SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal)
                throw new InvalidOperationException("Expected Built-in rendering on Metal.");
            VerifyShader("original");
            File.Copy(Path.Combine(Application.dataPath, "../Injected.shader"),
                Path.Combine(Application.dataPath, "QualifiedVariant.shader"), true);
            VerifyShader("injected");
            VerifyCompute();
            Debug.Log("UNITY_QUALIFIED_VARIANT_PASS " + Application.unityVersion + " Metal");
            EditorApplication.Exit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            EditorApplication.Exit(1);
        }
    }

    private static void VerifyShader(string scenario)
    {
        const string path = "Assets/QualifiedVariant.shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/QualifiedVariant" ||
            !shader.isSupported || ShaderUtil.ShaderHasError(shader))
            throw new InvalidOperationException("The HLSL overload signature Shader failed to import.");

        var material = new Material(shader);
        var mesh = new Mesh
        {
            vertices = new[] { new Vector3(-1, -1, 0), new Vector3(-1, 3, 0), new Vector3(3, -1, 0) },
            triangles = new[] { 0, 1, 2 }
        };
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            foreach (string name in new[] { "VariantA", "VariantB" })
            {
                int pass = material.FindPass(name);
                if (pass < 0)
                    throw new InvalidOperationException("Missing named Pass " + name);
                ShaderUtil.CompilePass(material, pass, true);
                if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                    throw new InvalidOperationException("Could not compile Pass " + name);

                RenderTexture.active = target;
                GL.Clear(false, true, Color.clear);
                if (!material.SetPass(pass))
                    throw new InvalidOperationException("Could not select Pass " + name);
                Graphics.DrawMeshNow(mesh, Matrix4x4.identity);
                pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
                Color32 actual = pixel.GetPixel(0, 0);
                Debug.Log($"UNITY_QUALIFIED_VARIANT_SHADER {scenario} {name} RGBA={actual.r},{actual.g},{actual.b},{actual.a}");
            }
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
    private static void VerifyCompute()
    {
        const string path = "Assets/QualifiedVariant.compute";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(path);
        if (shader == null || !SystemInfo.supportsComputeShaders)
            throw new InvalidOperationException("Expected the Compute asset and a compute-capable device.");

        ReadKernel(shader, "KernelA");
        ReadKernel(shader, "KernelB");
    }

    private static void ReadKernel(ComputeShader shader, string name)
    {
        int kernel = shader.FindKernel(name);
        var values = new[] { uint.MaxValue, uint.MaxValue };
        using (var buffer = new ComputeBuffer(values.Length, sizeof(uint)))
        {
            buffer.SetData(values);
            shader.SetBuffer(kernel, "Output", buffer);
            shader.Dispatch(kernel, 1, 1, 1);
            buffer.GetData(values);
        }
        Debug.Log($"UNITY_QUALIFIED_VARIANT_COMPUTE {name} values={string.Join(",", values)}");
    }
}
