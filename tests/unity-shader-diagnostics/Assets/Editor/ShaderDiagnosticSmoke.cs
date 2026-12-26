using System;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEngine;

public static class ShaderDiagnosticSmoke
{
    public static void Run()
    {
        try
        {
            Check("DiagnosticGood", null);
            Check("DiagnosticBracket", "float2(1.0, 0.0]");
            Check("DiagnosticSpelling", "UnityObjectToClipPso");
            Debug.Log("UNITY_SHADER_DIAGNOSTICS_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static void Check(string name, string brokenToken)
    {
        string path = "Assets/" + name + ".shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/" + name)
            throw new InvalidOperationException("Missing shader asset " + path);

        var material = new Material(shader);
        try
        {
            int pass = material.FindPass("DiagnosticProbe");
            if (pass >= 0)
                ShaderUtil.CompilePass(material, pass, true);
            var errors = ShaderUtil.GetShaderMessages(shader).Where(message => message.severity.ToString() == "Error").ToArray();
            foreach (var error in errors)
                Debug.Log("UNITY_SHADER_DIAGNOSTICS_ERROR asset=" + name + " line=" + error.line + " message=" + error.message);

            if (brokenToken == null)
            {
                if (pass != 0 || !ShaderUtil.IsPassCompiled(material, pass) || errors.Length != 0)
                    throw new InvalidOperationException("The valid control did not compile cleanly.");
                Debug.Log("UNITY_SHADER_DIAGNOSTICS_CONTROL asset=" + name + " compiled=true");
            }
            else
            {
                string[] lines = File.ReadAllLines(Path.Combine(Application.dataPath, name + ".shader"));
                int sourceLine = Array.FindIndex(lines, line => line.Contains(brokenToken)) + 1;
                if (sourceLine == 0 || !errors.Any(error => error.line == sourceLine ||
                    error.message.IndexOf(brokenToken, StringComparison.Ordinal) >= 0))
                    throw new InvalidOperationException("Expected a compiler error at the malformed source in " + name + ":" + sourceLine);
            }
        }
        finally
        {
            UnityEngine.Object.DestroyImmediate(material);
        }
    }
}
