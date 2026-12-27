using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class SymbolNavigationSmoke
{
    private const string Tint = "_NavigationTint";

    public static void Run()
    {
        try
        {
            if (GraphicsSettings.currentRenderPipeline != null || SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal)
                throw new InvalidOperationException("This navigation fixture requires Built-in and Metal.");
            Debug.Log("UNITY_SYMBOL_NAVIGATION_DEVICE " + Application.unityVersion + " " + SystemInfo.graphicsDeviceType);
            VerifyShader();
            VerifyCompute();
            Debug.Log("UNITY_SYMBOL_NAVIGATION_PASS " + Application.unityVersion);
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
        const string path = "Assets/Navigation.shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/SymbolNavigation" ||
            !shader.isSupported || ShaderUtil.ShaderHasError(shader))
            throw new InvalidOperationException("The symbol navigation Shader failed to import.");

        int property = shader.FindPropertyIndex(Tint);
        if (property < 0 || shader.GetPropertyName(property) != Tint ||
            shader.GetPropertyType(property) != ShaderPropertyType.Color ||
            shader.GetPropertyDescription(property) != "Navigation Tint" ||
            shader.GetPropertyDefaultVectorValue(property) != new Vector4(1, 0, 0, 1))
            throw new InvalidOperationException("Unexpected imported metadata for " + Tint);
        Debug.Log("UNITY_SYMBOL_NAVIGATION_PROPERTY _NavigationTint Color default=1,0,0,1");

        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            int pass = material.FindPass("Navigation");
            if (pass != 0 || !material.HasProperty(Tint))
                throw new InvalidOperationException("Missing Navigation Pass or Material property " + Tint);
            ShaderUtil.CompilePass(material, pass, true);
            if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("Navigation Pass failed to compile.");

            CheckPixel(material, pass, target, pixel, "default", new Color32(255, 0, 0, 255));
            material.SetColor(Tint, Color.green);
            CheckPixel(material, pass, target, pixel, "assigned", new Color32(0, 255, 0, 255));
        }
        finally
        {
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(pixel);
            UnityEngine.Object.DestroyImmediate(material);
        }
    }

    private static void CheckPixel(Material material, int pass, RenderTexture target, Texture2D pixel,
        string label, Color32 expected)
    {
        Graphics.Blit(Texture2D.blackTexture, target, material, pass);
        RenderTexture.active = target;
        pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
        Color32 actual = pixel.GetPixel(0, 0);
        if (!actual.Equals(expected))
            throw new InvalidOperationException("Unexpected " + label + " Navigation pixel: " + actual);
        Debug.Log("UNITY_SYMBOL_NAVIGATION_SHADER " + label + " RGBA=" +
            actual.r + "," + actual.g + "," + actual.b + "," + actual.a);
    }

    private static void VerifyCompute()
    {
        const string path = "Assets/Navigation.compute";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(path);
        if (shader == null || !SystemInfo.supportsComputeShaders || !shader.HasKernel("NavigationKernel"))
            throw new InvalidOperationException("The fixture requires a compute-capable device and NavigationKernel.");

        int kernel = shader.FindKernel("NavigationKernel");
        shader.GetKernelThreadGroupSizes(kernel, out uint x, out uint y, out uint z);
        if (x != 1 || y != 1 || z != 1)
            throw new InvalidOperationException("Unexpected NavigationKernel thread group size.");
        var values = new uint[1];
        using (var buffer = new ComputeBuffer(1, sizeof(uint)))
        {
            buffer.SetData(values);
            shader.SetBuffer(kernel, "Output", buffer);
            shader.Dispatch(kernel, 1, 1, 1);
            buffer.GetData(values);
        }
        if (values[0] != 23)
            throw new InvalidOperationException("Unexpected NavigationKernel output: " + values[0]);
        Debug.Log("UNITY_SYMBOL_NAVIGATION_COMPUTE NavigationKernel threads=1,1,1 value=23");
    }
}
