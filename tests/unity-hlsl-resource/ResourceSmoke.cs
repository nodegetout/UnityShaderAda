using System;
using System.IO;
using System.Runtime.InteropServices;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class ResourceSmoke
{
    [Serializable]
    private sealed class Matrix
    {
        public string[] shaderNames;
        public string[] computeNames;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Payload
    {
        public float tone;
        public Vector3 lanes;
    }

    public static void Run()
    {
        try
        {
            if (GraphicsSettings.currentRenderPipeline != null || SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal)
                throw new InvalidOperationException("Expected Built-in rendering on Metal.");
            var matrix = JsonUtility.FromJson<Matrix>(File.ReadAllText(Path.Combine(Application.dataPath, "../ResourceCases.json")));
            var texture = new Texture2D(2, 2, TextureFormat.RGBA32, false, true)
            {
                name = "ProbeTexture",
                filterMode = FilterMode.Point,
                wrapMode = TextureWrapMode.Clamp
            };
            texture.SetPixels32(new[] {
                new Color32(17, 23, 31, 255), new Color32(29, 37, 43, 255),
                new Color32(41, 47, 53, 255), new Color32(59, 61, 67, 255),
            });
            texture.Apply();
            using (var buffer = new ComputeBuffer(2, 16))
            {
                buffer.SetData(new[] {
                    new Payload { tone = 13, lanes = new Vector3(2, 3, 4) },
                    new Payload { tone = 31, lanes = new Vector3(7, 37, 11) },
                });
                foreach (string name in matrix.shaderNames)
                    Debug.Log($"UNITY_RESOURCE_CASE Shader {name} {ObserveShader(name, texture, buffer)}");
                foreach (string name in matrix.computeNames)
                    Debug.Log($"UNITY_RESOURCE_CASE Compute {name} {ObserveCompute(name, texture, buffer)}");
            }
            UnityEngine.Object.DestroyImmediate(texture);
            Debug.Log("UNITY_RESOURCE_PASS " + Application.unityVersion + " Metal");
            EditorApplication.Exit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            EditorApplication.Exit(1);
        }
    }

    private static string ObserveShader(string name, Texture texture, ComputeBuffer buffer)
    {
        var shader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/" + name + ".shader");
        if (shader == null || !shader.isSupported)
            return "unavailable";
        var material = new Material(shader);
        try
        {
            material.SetTexture("ProbeTexture", texture);
            material.SetBuffer("ProbeBuffer", buffer);
            int pass = material.FindPass("ObserveResource");
            if (pass < 0)
                return "missing-pass";
            ShaderUtil.CompilePass(material, pass, true);
            Report("Shader", name, ShaderUtil.GetShaderMessages(shader));
            if (ShaderUtil.ShaderHasError(shader))
                return "error";
            if (!ShaderUtil.IsPassCompiled(material, pass))
                return "uncompiled";
            return "pixel=" + ReadPixel(material, pass);
        }
        finally
        {
            UnityEngine.Object.DestroyImmediate(material);
        }
    }

    private static string ReadPixel(Material material, int pass)
    {
        var previous = RenderTexture.active;
        var mesh = new Mesh
        {
            vertices = new[] { new Vector3(-1, -1, 0), new Vector3(-1, 3, 0), new Vector3(3, -1, 0) },
            triangles = new[] { 0, 1, 2 }
        };
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        try
        {
            RenderTexture.active = target;
            GL.Clear(false, true, Color.clear);
            if (!material.SetPass(pass))
                throw new InvalidOperationException("Could not select the resource Pass.");
            Graphics.DrawMeshNow(mesh, Matrix4x4.identity);
            pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 output = pixel.GetPixel(0, 0);
            return $"{output.r},{output.g},{output.b},{output.a}";
        }
        finally
        {
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(mesh);
            UnityEngine.Object.DestroyImmediate(pixel);
        }
    }

    private static string ObserveCompute(string name, Texture texture, ComputeBuffer buffer)
    {
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>("Assets/" + name + ".compute");
        if (shader == null || !shader.HasKernel("ObserveResource"))
            return "unavailable";
        int kernel = shader.FindKernel("ObserveResource");
        bool supported = shader.IsSupported(kernel);
        Report("Compute", name, ShaderUtil.GetComputeShaderMessages(shader));
        if (!supported)
            return "error";
        var values = new[] { uint.MaxValue };
        using (var output = new ComputeBuffer(1, sizeof(uint)))
        using (var writable = new ComputeBuffer(2, 16))
        {
            output.SetData(values);
            writable.SetData(new Payload[2]);
            shader.SetBuffer(kernel, "Output", output);
            if (name == "ComputeLoad") shader.SetTexture(kernel, "ProbeTexture", texture);
            if (name == "ComputeStructuredField" || name == "ComputeRWStructWriteRead")
                shader.SetBuffer(kernel, "ProbeBuffer", buffer);
            if (name.StartsWith("ComputeRW", StringComparison.Ordinal))
                shader.SetBuffer(kernel, "ProbeWrite", writable);
            shader.Dispatch(kernel, 1, 1, 1);
            output.GetData(values);
        }
        return "value=" + values[0];
    }

    private static void Report(string kind, string name, ShaderMessage[] messages)
    {
        foreach (var message in messages)
            Debug.Log($"UNITY_RESOURCE_COMPILER {kind} {name} {message.severity} {message.platform} " +
                $"{message.file}:{message.line} {message.message.Replace('\r', ' ').Replace('\n', ' ')}");
    }
}
