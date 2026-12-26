using System;
using UnityEditor;
using UnityEditor.PackageManager;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

public static class MeshPreviewUrpSmoke
{
    private const string EditorVersion = "7000.0.0b2";
    private const string PackageVersion = "17.7.0";
    private const string CorePath =
        "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl";

    public static void Setup()
    {
        try
        {
            var package = UnityEditor.PackageManager.PackageInfo.FindForAssetPath(CorePath);
            if (Application.unityVersion != EditorVersion || package == null ||
                package.version != PackageVersion || package.source != PackageSource.BuiltIn)
                throw new InvalidOperationException("Expected Unity " + EditorVersion + " with built-in URP " + PackageVersion);

            var renderer = ScriptableObject.CreateInstance<UniversalRendererData>();
            AssetDatabase.CreateAsset(renderer, "Assets/SmokeRenderer.asset");
            var pipeline = UniversalRenderPipelineAsset.Create(renderer);
            AssetDatabase.CreateAsset(pipeline, "Assets/SmokePipeline.asset");
            QualitySettings.renderPipeline = null;
            GraphicsSettings.defaultRenderPipeline = pipeline;
            AssetDatabase.SaveAssets();

            AssetDatabase.ImportAsset("Assets/PreviewMesh.shader",
                ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            MeshPreviewSmoke.Setup();

            var material = AssetDatabase.LoadAssetAtPath<Material>("Assets/Cyan.mat");
            if (material == null || material.GetTag("RenderPipeline", false) != "UniversalPipeline" ||
                GraphicsSettings.currentRenderPipeline != pipeline)
                throw new InvalidOperationException("The Mesh preview fixture did not activate the intended URP renderer.");

            Debug.Log("UNITY_ADA_MESH_URP_ACTIVE " + Application.unityVersion + " " +
                package.version + " " + package.source);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }
}
