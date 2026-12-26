using System;
using UnityEditor;
using UnityEditor.PackageManager;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.HighDefinition;

public static class HdrpImportSmoke
{
    private const string Header =
        "Packages/com.unity.render-pipelines.high-definition/Runtime/ShaderLibrary/ShaderVariables.hlsl";
    private const string ShaderPath = "Assets/HdrpSmoke.shader";

    public static void Run()
    {
        try
        {
            var package = UnityEditor.PackageManager.PackageInfo.FindForAssetPath(Header);
            if (Application.unityVersion != "7000.0.0b2" ||
                package == null || package.version != "17.7.0" || package.source != PackageSource.BuiltIn)
                throw new InvalidOperationException("Expected Editor 7000.0.0b2 and built-in HDRP 17.7.0.");

            var pipeline = ScriptableObject.CreateInstance<HDRenderPipelineAsset>();
            AssetDatabase.CreateAsset(pipeline, "Assets/SmokePipeline.asset");
            QualitySettings.renderPipeline = null;
            GraphicsSettings.defaultRenderPipeline = pipeline;
            AssetDatabase.SaveAssets();
            if (GraphicsSettings.currentRenderPipeline != pipeline)
                throw new InvalidOperationException("The HDRP asset did not become active.");

            Debug.Log("HDRP_SMOKE_ACTIVE " + package.name + " " + package.version + " " + package.source);
            AssetDatabase.ImportAsset(ShaderPath,
                ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(ShaderPath);
            if (shader == null || shader.name != "Hidden/UnityShaderAssist/HdrpImportSmoke")
                throw new InvalidOperationException("The expected HDRP shader did not import.");

            CompilePass(shader);
            Debug.Log("UNITY_HDRP_SHADER_IMPORT_PASS " + Application.unityVersion + " " + package.version);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static void CompilePass(Shader shader)
    {
        var material = new Material(shader);
        try
        {
            if (!shader.isSupported || material.passCount != 1 ||
                material.GetTag("RenderPipeline", false) != "HDRenderPipeline")
                throw new InvalidOperationException("The HDRP pass is unavailable for this device.");

            ShaderUtil.CompilePass(material, 0, true);
            foreach (var message in ShaderUtil.GetShaderMessages(shader))
                Debug.Log("Shader compiler " + message.severity + ": " + message.message);

            if (!ShaderUtil.IsPassCompiled(material, 0) || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("The HDRP shader pass did not compile successfully.");
        }
        finally
        {
            UnityEngine.Object.DestroyImmediate(material);
        }
    }
}
