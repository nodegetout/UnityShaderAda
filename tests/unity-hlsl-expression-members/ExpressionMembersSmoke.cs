using System;
using System.IO;
using System.Reflection;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class ExpressionMembersSmoke
{
    [Serializable]
    private sealed class Matrix
    {
        public string[] names;
    }

    public static void Run()
    {
        try
        {
            if (GraphicsSettings.currentRenderPipeline != null || SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal)
                throw new InvalidOperationException("This expression members matrix requires Built-in and Metal.");

            var matrix = JsonUtility.FromJson<Matrix>(File.ReadAllText(Path.Combine(Application.dataPath, "../ExpressionMembersCases.json")));
            if (matrix?.names == null || matrix.names.Length == 0)
                throw new InvalidOperationException("Missing expression members matrix.");

            Debug.Log("UNITY_EXPRESSION_MEMBERS_DEVICE " + Application.unityVersion + " " + SystemInfo.graphicsDeviceType);
            foreach (string name in matrix.names)
                Debug.Log("UNITY_EXPRESSION_MEMBERS_CASE " + name + " " + Observe(name));
            Debug.Log("UNITY_EXPRESSION_MEMBERS_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            EditorApplication.Exit(1);
        }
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
            int pass = material.FindPass("ObserveExpressionMembers");
            if (pass >= 0 && shader.isSupported)
                ShaderUtil.CompilePass(material, pass, true);
            bool compiled = pass >= 0 && shader.isSupported && ShaderUtil.IsPassCompiled(material, pass);
            bool error = ShaderUtil.ShaderHasError(shader);
            foreach (var message in ShaderUtil.GetShaderMessages(shader))
            {
                object diagnostic = message;
                var fields = diagnostic.GetType();
                const BindingFlags flags = BindingFlags.Public | BindingFlags.Instance | BindingFlags.IgnoreCase;
                object column = fields.GetProperty("column", flags)?.GetValue(diagnostic) ??
                    fields.GetField("column", flags)?.GetValue(diagnostic);
                Debug.Log("UNITY_EXPRESSION_MEMBERS_COMPILER " + name + " " + message.severity + " " +
                    message.platform + " " + message.file + ":" + message.line + " column=" + (column ?? "unavailable") +
                    " " + message.message.Replace('\r', ' ').Replace('\n', ' '));
            }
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
