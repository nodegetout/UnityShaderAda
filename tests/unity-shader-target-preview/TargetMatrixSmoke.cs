using System;
using System.IO;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class TargetMatrixSmoke
{
    [Serializable]
    private sealed class Case
    {
        public string name;
        public bool compute;
        public bool required;
        public string[] keywords;
    }

    [Serializable]
    private sealed class Matrix
    {
        public Case[] cases;
    }

    public static void Run()
    {
        try
        {
            if (GraphicsSettings.currentRenderPipeline != null || SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal)
                throw new InvalidOperationException("This target matrix requires Built-in and Metal.");
            var matrix = JsonUtility.FromJson<Matrix>(File.ReadAllText(Path.Combine(Application.dataPath, "../TargetCases.json")));
            if (matrix?.cases == null || matrix.cases.Length == 0)
                throw new InvalidOperationException("Missing target matrix.");
            Debug.Log("UNITY_TARGET_MATRIX_DEVICE " + Application.unityVersion + " " + SystemInfo.graphicsDeviceType);
            foreach (var row in matrix.cases)
            {
                try
                {
                    int value = row.compute ? ReadCompute(row) : ReadGraphics(row);
                    Debug.Log("UNITY_TARGET_MATRIX_CASE " + row.name + " SHADER_TARGET=" + value);
                }
                catch (Exception error) when (!row.required)
                {
                    Debug.Log("UNITY_TARGET_MATRIX_CASE " + row.name + " REJECTED=" + OneLine(error.Message));
                }
            }
            Debug.Log("UNITY_TARGET_MATRIX_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            EditorApplication.Exit(1);
        }
    }

    private static int ReadGraphics(Case row)
    {
        string path = "Assets/" + row.name + ".shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null)
            throw new InvalidOperationException("No Shader asset imported.");
        var material = new Material(shader);
        var previous = RenderTexture.active;
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        try
        {
            foreach (string name in row.keywords)
            {
                var keyword = shader.keywordSpace.FindKeyword(name);
                if (!keyword.isValid)
                    throw new InvalidOperationException("Local keyword is unavailable: " + name);
                material.EnableKeyword(keyword);
            }

            int pass = material.FindPass("ObserveTarget");
            if (pass >= 0 && shader.isSupported)
                ShaderUtil.CompilePass(material, pass, true);
            ReportMessages(row.name, ShaderUtil.GetShaderMessages(shader));
            if (pass < 0 || !shader.isSupported || !ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("No supported compiled Pass.");

            Graphics.Blit(Texture2D.blackTexture, target, material, pass);
            RenderTexture.active = target;
            pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 output = pixel.GetPixel(0, 0);
            if (output.r == 0 || output.g != 255 || output.b != 0 || output.a != 255)
                throw new InvalidOperationException("Invalid target marker pixel: " + output);
            return output.r;
        }
        finally
        {
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(pixel);
            UnityEngine.Object.DestroyImmediate(material);
        }
    }

    private static int ReadCompute(Case row)
    {
        string path = "Assets/" + row.name + ".compute";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(path);
        if (shader == null || !SystemInfo.supportsComputeShaders)
            throw new InvalidOperationException("No usable Compute Shader asset.");

        var values = new[] { uint.MaxValue };
        try
        {
            int kernel = shader.FindKernel("ReadTarget");
            using (var output = new ComputeBuffer(1, sizeof(uint)))
            {
                output.SetData(values);
                shader.SetBuffer(kernel, "Output", output);
                shader.Dispatch(kernel, 1, 1, 1);
                output.GetData(values);
            }
        }
        finally
        {
            ReportMessages(row.name, ShaderUtil.GetComputeShaderMessages(shader));
        }
        if (values[0] == uint.MaxValue)
            throw new InvalidOperationException("No Compute value was written.");
        return checked((int)values[0]);
    }

    private static void ReportMessages(string name, ShaderMessage[] messages)
    {
        foreach (var message in messages)
        {
            Debug.Log("UNITY_TARGET_MATRIX_COMPILER " + name + " " + message.severity + " " +
                message.platform + " " + message.file + ":" + message.line + " " + OneLine(message.message));
        }
    }

    private static string OneLine(string message)
    {
        return message.Replace('\r', ' ').Replace('\n', ' ');
    }
}
