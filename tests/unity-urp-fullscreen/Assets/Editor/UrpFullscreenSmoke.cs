using System;
using System.Globalization;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using Object = UnityEngine.Object;

public static class UrpFullscreenSmoke
{
    private const string ShaderPath = "Assets/UrpFullscreen.shader";
    private const string ShaderName = "Hidden/UnityShaderAda/TemplateUrpFullscreen";
    private const string StrengthProperty = "_EffectStrength";
    private const int Size = 16;
    private static readonly Color32 Left = new Color32(204, 51, 26, 191);
    private static readonly Color32 Right = new Color32(26, 102, 230, 89);

    public static void Run()
    {
        try
        {
            if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null)
                throw new InvalidOperationException("The smoke test requires a graphics device.");

            var package = UnityEditor.PackageManager.PackageInfo.FindForAssetPath(
                "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl");
            if (package == null)
                throw new InvalidOperationException("URP did not resolve.");
            Debug.Log($"UNITY_URP_FULLSCREEN_DEVICE {SystemInfo.graphicsDeviceType} {package.source}");

            var renderer = ScriptableObject.CreateInstance<UniversalRendererData>();
            AssetDatabase.CreateAsset(renderer, "Assets/FullscreenRenderer.asset");
            var pipeline = UniversalRenderPipelineAsset.Create(renderer);
            AssetDatabase.CreateAsset(pipeline, "Assets/FullscreenPipeline.asset");
            QualitySettings.renderPipeline = null;
            GraphicsSettings.defaultRenderPipeline = pipeline;
            AssetDatabase.SaveAssets();
            if (GraphicsSettings.currentRenderPipeline != pipeline)
                throw new InvalidOperationException("URP did not become the active render pipeline.");

            AssetDatabase.ImportAsset(ShaderPath, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(ShaderPath);
            if (shader == null || shader.name != ShaderName || !shader.isSupported)
                throw new InvalidOperationException("The expected URP fullscreen shader is unavailable.");

            VerifyPixels(shader);
            Debug.Log($"UNITY_URP_FULLSCREEN_PASS {Application.unityVersion} {package.version}");
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static void VerifyPixels(Shader shader)
    {
        var material = new Material(shader);
        var input = new Texture2D(Size, Size, TextureFormat.RGBA32, false, true);
        var output = new RenderTexture(Size, Size, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var readback = new Texture2D(Size, Size, TextureFormat.RGBA32, false, true);
        var previousActive = RenderTexture.active;
        RTHandle source = null;
        try
        {
            int pass = material.FindPass("Fullscreen");
            if (pass < 0 || material.GetTag("RenderPipeline", false) != "UniversalPipeline" ||
                !material.HasProperty(StrengthProperty) || material.GetFloat(StrengthProperty) != 0)
                throw new InvalidOperationException("The Fullscreen pass or its zero strength default is unavailable.");
            ShaderUtil.CompilePass(material, pass, true);
            foreach (var message in ShaderUtil.GetShaderMessages(shader))
                Debug.Log($"Shader compiler {message.severity}: {message.message}");
            if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("The Fullscreen pass did not compile successfully.");

            var pixels = new Color32[Size * Size];
            for (int y = 0; y < Size; y++)
                for (int x = 0; x < Size; x++)
                    pixels[y * Size + x] = x < Size / 2 ? Left : Right;
            input.SetPixels32(pixels);
            input.Apply(false, false);
            source = RTHandles.Alloc(input);
            if (!output.Create())
                throw new InvalidOperationException("Could not allocate the linear RGBA render target.");

            using (var commands = new CommandBuffer { name = "UnityShaderAda URP fullscreen smoke" })
            {
                foreach (float strength in new[] { 0f, 0.5f, 1f })
                {
                    if (strength != 0)
                        material.SetFloat(StrengthProperty, strength);
                    commands.Clear();
                    commands.SetRenderTarget(output);
                    commands.SetViewport(new Rect(0, 0, Size, Size));
                    commands.ClearRenderTarget(false, true, Color.magenta);
                    Blitter.BlitTexture(commands, source, new Vector4(1, 1, 0, 0), material, pass);
                    Graphics.ExecuteCommandBuffer(commands);
                    RenderTexture.active = output;
                    readback.ReadPixels(new Rect(0, 0, Size, Size), 0, 0, false);
                    CheckPixel(readback.GetPixel(Size / 4, Size / 2), Left, strength, "left");
                    CheckPixel(readback.GetPixel(3 * Size / 4, Size / 2), Right, strength, "right");
                }
            }
        }
        finally
        {
            RenderTexture.active = previousActive;
            source?.Release();
            output.Release();
            Object.DestroyImmediate(output);
            Object.DestroyImmediate(readback);
            Object.DestroyImmediate(input);
            Object.DestroyImmediate(material);
        }
    }

    private static void CheckPixel(Color actual, Color original, float strength, string side)
    {
        float luma = 0.2126f * original.r + 0.7152f * original.g + 0.0722f * original.b;
        var expected = Color.Lerp(original, new Color(luma, luma, luma, original.a), strength);
        Debug.Log(string.Format(CultureInfo.InvariantCulture,
            "UNITY_URP_FULLSCREEN_PIXEL {0} {1} rgba={2:F3},{3:F3},{4:F3},{5:F3}",
            strength, side, actual.r, actual.g, actual.b, actual.a));
        for (int channel = 0; channel < 4; channel++)
            if (Mathf.Abs(actual[channel] - expected[channel]) > 0.02f)
                throw new InvalidOperationException($"Strength {strength}, {side}: expected {expected}, received {actual}.");
    }
}
