using System;
using UnityEditor;
using UnityEditor.PackageManager;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

public static class UrpImportSmoke
{
    private const string EditorVersion = "7000.0.0b2";
    private const string PackageVersion = "17.7.0";
    private const string ShaderPath = "Assets/UrpSmoke.shader";
    private const string CorePath =
        "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl";

    public static void Run()
    {
        try
        {
            if (Application.unityVersion != EditorVersion)
                throw new InvalidOperationException("Unexpected Editor: " + Application.unityVersion);

            var package = UnityEditor.PackageManager.PackageInfo.FindForAssetPath(CorePath);
            if (package == null || package.version != PackageVersion || package.source != PackageSource.BuiltIn)
                throw new InvalidOperationException("Expected the Editor's built-in URP " + PackageVersion);

            var renderer = ScriptableObject.CreateInstance<UniversalRendererData>();
            AssetDatabase.CreateAsset(renderer, "Assets/SmokeRenderer.asset");
            var pipeline = UniversalRenderPipelineAsset.Create(renderer);
            AssetDatabase.CreateAsset(pipeline, "Assets/SmokePipeline.asset");
            QualitySettings.renderPipeline = null;
            GraphicsSettings.defaultRenderPipeline = pipeline;
            AssetDatabase.SaveAssets();
            if (GraphicsSettings.currentRenderPipeline != pipeline)
                throw new InvalidOperationException("The URP asset did not become active.");

            Debug.Log("URP_SMOKE_ACTIVE " + package.name + " " + package.version + " " + package.source);

            AssetDatabase.ImportAsset(ShaderPath,
                ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(ShaderPath);
            if (shader == null || shader.name != "Hidden/UnityShaderAssist/UrpImportSmoke")
                throw new InvalidOperationException("The expected URP shader did not import.");

            var material = new Material(shader);
            bool passCompiled;
            try
            {
                if (!shader.isSupported || material.passCount != 1 ||
                    material.GetTag("RenderPipeline", false) != "UniversalPipeline")
                    throw new InvalidOperationException("The URP pass is unavailable for this device.");

                ShaderUtil.CompilePass(material, 0, true);
                passCompiled = ShaderUtil.IsPassCompiled(material, 0);
            }
            finally
            {
                UnityEngine.Object.DestroyImmediate(material);
            }

            foreach (var message in ShaderUtil.GetShaderMessages(shader))
                Debug.Log("Shader compiler " + message.severity + ": " + message.message);

            if (!passCompiled || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("The URP shader pass did not compile successfully.");

            Debug.Log("UNITY_URP_SHADER_IMPORT_PASS " + Application.unityVersion + " " + package.version);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }
}
