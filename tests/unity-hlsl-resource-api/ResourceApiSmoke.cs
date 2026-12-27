using System;
using System.IO;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class ResourceApiSmoke
{
    [Serializable]
    private sealed class Matrix
    {
        public string[] shaders;
        public string[] computes;
    }

    public static void Run()
    {
        try
        {
            if (SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal)
                throw new InvalidOperationException("Expected Metal.");
            var matrix = JsonUtility.FromJson<Matrix>(File.ReadAllText(Path.Combine(Application.dataPath, "../ResourceApiCases.json")));
            foreach (var name in matrix.shaders)
            {
                var shader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/" + name + ".shader");
                var material = new Material(shader);
                try
                {
                    ShaderUtil.CompilePass(material, 0, true);
                    bool failed = ShaderUtil.ShaderHasError(shader);
                    if (!failed && !ShaderUtil.IsPassCompiled(material, 0))
                        throw new InvalidOperationException("The shader pass did not compile: " + name);
                    Report(name, failed, ShaderUtil.GetShaderMessages(shader));
                }
                finally
                {
                    UnityEngine.Object.DestroyImmediate(material);
                }
            }
            foreach (var name in matrix.computes)
            {
                var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>("Assets/" + name + ".compute");
                if (shader == null || !shader.HasKernel("Probe"))
                    throw new InvalidOperationException("Missing compute fixture: " + name);
                bool supported = shader.IsSupported(shader.FindKernel("Probe"));
                Report(name, !supported, ShaderUtil.GetComputeShaderMessages(shader));
            }
            Debug.Log("UNITY_RESOURCE_API_PASS " + Application.unityVersion + " Metal");
            EditorApplication.Exit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            EditorApplication.Exit(1);
        }
    }

    private static void Report(string name, bool error, ShaderMessage[] messages)
    {
        Debug.Log($"UNITY_RESOURCE_API_CASE {name} {(error ? "error" : "compiled")}");
        foreach (var message in messages)
            Debug.Log($"UNITY_RESOURCE_API_COMPILER {name} {message.severity} {message.platform} " +
                $"{message.file}:{message.line} {message.message.Replace('\r', ' ').Replace('\n', ' ')}");
    }
}
