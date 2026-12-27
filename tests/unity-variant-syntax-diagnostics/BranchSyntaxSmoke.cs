using System;
using System.IO;
using System.Text.RegularExpressions;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class BranchSyntaxSmoke
{
    public static void Run()
    {
        try
        {
            if (SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal || GraphicsSettings.currentRenderPipeline != null)
                throw new InvalidOperationException("This syntax fixture requires the Built-in Render Pipeline and Metal.");
            Debug.Log("UNITY_BRANCH_SYNTAX_DEVICE " + Application.unityVersion + " " + SystemInfo.graphicsDeviceType);
            VerifyShader();
            VerifyMalformedBranch();
            Debug.Log("UNITY_BRANCH_SYNTAX_PASS " + Application.unityVersion);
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
        const string path = "Assets/BranchSyntax.shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/BranchSyntax" ||
            !shader.isSupported || ShaderUtil.ShaderHasError(shader))
            throw new InvalidOperationException("The active-branch syntax Shader failed to import.");

        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            int pass = material.FindPass("BranchSyntax");
            if (pass != 0)
                throw new InvalidOperationException("Expected BranchSyntax to be the first pass.");
            ShaderUtil.CompilePass(material, pass, true);
            if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("BranchSyntax failed to compile.");

            Graphics.Blit(Texture2D.blackTexture, target, material, pass);
            RenderTexture.active = target;
            pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 actual = pixel.GetPixel(0, 0);
            if (!actual.Equals(new Color32(0, 255, 0, 255)))
                throw new InvalidOperationException("Unexpected BranchSyntax center pixel: " + actual);
            Debug.Log("UNITY_BRANCH_SYNTAX_SHADER BranchSyntax RGBA=0,255,0,255");
        }
        finally
        {
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(pixel);
            UnityEngine.Object.DestroyImmediate(material);
        }
    }

    private static void VerifyMalformedBranch()
    {
        const string file = "BranchSyntaxMalformed.shader";
        const string path = "Assets/" + file;
        string[] source = File.ReadAllLines(Path.Combine(Application.dataPath, file));
        int marker = Array.FindIndex(source, line => line.Contains("// BAD_BRANCH_DELIMITER")) + 1;
        if (marker == 0)
            throw new InvalidOperationException("Missing malformed branch marker.");
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/BranchSyntaxMalformed")
            throw new InvalidOperationException("The malformed branch Shader could not be loaded for diagnostics.");

        var material = new Material(shader);
        try
        {
            int pass = material.FindPass("BranchSyntax");
            if (pass >= 0)
                ShaderUtil.CompilePass(material, pass, true);
        }
        finally
        {
            UnityEngine.Object.DestroyImmediate(material);
        }

        var syntax = new Regex(@"syntax|unexpected|expected|parenthes|parse", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        foreach (var message in ShaderUtil.GetShaderMessages(shader))
        {
            if (!string.Equals(message.severity.ToString(), "Error", StringComparison.OrdinalIgnoreCase))
                continue;
            Debug.Log("Compiler " + message.platform + " " + message.file + ":" + message.line + ": " + message.message);
            if (Math.Abs(message.line - marker) <= 1 && syntax.IsMatch(message.message))
            {
                Debug.Log("UNITY_BRANCH_SYNTAX_DIAGNOSTIC " + message.platform + " " + file + ":" + message.line +
                    " " + message.message.Replace('\r', ' ').Replace('\n', ' '));
                Debug.Log("UNITY_BRANCH_SYNTAX_REJECT " + file + ":" + message.line);
                return;
            }
        }
        throw new InvalidOperationException("Expected a delimiter diagnostic at " + path + ":" + marker);
    }
}
