using System;
using System.IO;
using UnityEditor;
using UnityEditor.Rendering;
using UnityEngine;
using UnityEngine.Rendering;

public static class MacroOperatorSmoke
{
    [Serializable]
    private sealed class Matrix
    {
        public string[] names;
        public bool testCompute;
        public bool testComputedIncludes;
        public string[] computeDiagnosticNames;
        public string precisionModel;
    }

    public static void Run()
    {
        try
        {
            if (GraphicsSettings.currentRenderPipeline != null || SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal)
                throw new InvalidOperationException("This macro operator matrix requires Built-in and Metal.");

            var matrix = JsonUtility.FromJson<Matrix>(File.ReadAllText(Path.Combine(Application.dataPath, "../MacroOperatorCases.json")));
            if (matrix?.names == null || matrix.names.Length == 0)
                throw new InvalidOperationException("Missing macro operator matrix.");

            Debug.Log("UNITY_MACRO_OPERATORS_DEVICE " + Application.unityVersion + " " + SystemInfo.graphicsDeviceType);
            if (!string.IsNullOrEmpty(matrix.precisionModel))
            {
                var model = (ShaderPrecisionModel)Enum.Parse(typeof(ShaderPrecisionModel), matrix.precisionModel);
                PlayerSettings.SetShaderPrecisionModel(model);
                AssetDatabase.SaveAssets();
                Debug.Log($"UNITY_MACRO_OPERATORS_PRECISION {PlayerSettings.GetShaderPrecisionModel()}");
                foreach (string name in matrix.names)
                {
                    Reimport("Assets/" + name + ".shader");
                }
                foreach (string name in matrix.computeDiagnosticNames)
                    Reimport("Assets/" + name + ".compute");
            }
            foreach (string name in matrix.names)
                Debug.Log("UNITY_MACRO_OPERATORS_CASE " + name + " " + Observe(name));
            foreach (string name in matrix.computeDiagnosticNames ?? Array.Empty<string>())
            {
                var shader = LoadCompute(name);
                var messages = ShaderUtil.GetComputeShaderMessages(shader);
                foreach (var message in messages)
                    Debug.Log($"UNITY_MACRO_OPERATORS_COMPILER {name} {message.severity} {message.platform} {message.file}:{message.line} {message.message}");
                if (!string.IsNullOrEmpty(matrix.precisionModel) && !Array.Exists(messages, message => message.severity == ShaderCompilerMessageSeverity.Error))
                    Debug.Log($"UNITY_MACRO_OPERATORS_PRECISION_COMPUTE {name} value={ReadComputeValue(shader, "Run")}");
            }
            if (matrix.testCompute)
            {
                var shader = LoadCompute("PasteOperators");
                ReadCompute(shader, "LiteralProfile", 11);
                ReadCompute(shader, "ExpandedProfile", 22);
            }
            if (matrix.testComputedIncludes)
            {
                var shader = LoadCompute("ComputedIncludes");
                ReadCompute(shader, "QuotedProfile", 17);
                ReadCompute(shader, "StringifiedProfile", 29);
            }
            Debug.Log("UNITY_MACRO_OPERATORS_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            EditorApplication.Exit(1);
        }
    }

    private static void Reimport(string path)
    {
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
    }

    private static ComputeShader LoadCompute(string name)
    {
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>($"Assets/{name}.compute");
        if (shader == null || !SystemInfo.supportsComputeShaders)
            throw new InvalidOperationException($"Expected imported Compute shader {name} and a compute-capable device.");
        return shader;
    }

    private static void ReadCompute(ComputeShader shader, string name, uint expected)
    {
        uint value = ReadComputeValue(shader, name);
        if (value != expected)
            throw new InvalidOperationException($"Expected {name} to write {expected}, got {value}.");
        Debug.Log($"UNITY_MACRO_OPERATORS_COMPUTE {name} value={value}");
    }

    private static uint ReadComputeValue(ComputeShader shader, string name)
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
        return values[0];
    }

    private static string Observe(string name)
    {
        string path = "Assets/" + name + ".shader";
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null)
            return "missing";

        var material = new Material(shader);
        try
        {
            int pass = material.FindPass("ObserveOperator");
            if (pass >= 0 && shader.isSupported)
                ShaderUtil.CompilePass(material, pass, true);
            bool compiled = pass >= 0 && shader.isSupported && ShaderUtil.IsPassCompiled(material, pass);
            bool error = ShaderUtil.ShaderHasError(shader);
            foreach (var message in ShaderUtil.GetShaderMessages(shader))
                Debug.Log("UNITY_MACRO_OPERATORS_COMPILER " + name + " " + message.severity + " " +
                    message.platform + " " + message.file + ":" + message.line + " " + message.message);
            string status = $"supported={shader.isSupported} pass={pass} compiled={compiled} error={error}";
            return compiled && !error ? status + " pixel=" + ReadPixel(material, pass) : status;
        }
        finally
        {
            UnityEngine.Object.DestroyImmediate(material);
        }
    }

    private static string ReadPixel(Material material, int pass)
    {
        var previous = RenderTexture.active;
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        try
        {
            Graphics.Blit(Texture2D.blackTexture, target, material, pass);
            RenderTexture.active = target;
            pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 output = pixel.GetPixel(0, 0);
            return $"{output.r},{output.g},{output.b},{output.a}";
        }
        finally
        {
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(pixel);
        }
    }
}
