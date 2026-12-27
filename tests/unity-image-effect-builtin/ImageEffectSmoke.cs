using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class ImageEffectSmoke
{
    public static void Run()
    {
        try
        {
            if (GraphicsSettings.currentRenderPipeline != null)
                throw new InvalidOperationException("The image effect test requires the Built-in Render Pipeline.");

            const string path = "Assets/BuiltinImageEffect.shader";
            AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
            if (shader == null || shader.name != "Hidden/UnityShaderAda/TemplateBuiltinImageEffect" ||
                !shader.isSupported || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("The exported Built-in image effect Shader failed to import.");

            var material = new Material(shader);
            try
            {
                int pass = material.FindPass("ImageEffect");
                if (pass < 0 || !material.HasProperty("_MainTex") || !material.HasProperty("_EffectStrength") ||
                    material.GetFloat("_EffectStrength") != 0)
                    throw new InvalidOperationException("Expected ImageEffect, _MainTex and _EffectStrength with default 0.");

                ShaderUtil.CompilePass(material, pass, true);
                if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                    throw new InvalidOperationException("The ImageEffect pass failed to compile.");

                var red = new Color32(255, 0, 0, 64);
                var green = new Color32(0, 255, 0, 191);
                VerifyPixel(material, pass, "default-red", red, red);
                VerifyPixel(material, pass, "default-green", green, green);

                material.SetFloat("_EffectStrength", 1);
                VerifyPixel(material, pass, "gray-red", red, Gray(0.2126f, red.a), 1);
                VerifyPixel(material, pass, "gray-green", green, Gray(0.7152f, green.a), 1);
            }
            finally
            {
                UnityEngine.Object.DestroyImmediate(material);
            }
            Debug.Log("UNITY_IMAGE_EFFECT_BUILTIN_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static Color32 Gray(float linearLuminance, byte alpha)
    {
        byte channel = (byte)Mathf.RoundToInt(255 * linearLuminance);
        return new Color32(channel, channel, channel, alpha);
    }

    private static void VerifyPixel(Material material, int pass, string label, Color32 input, Color32 expected, int colorTolerance = 0)
    {
        var source = new Texture2D(2, 2, TextureFormat.RGBA32, false, true);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var previous = RenderTexture.active;
        bool previousSrgbWrite = GL.sRGBWrite;
        try
        {
            source.SetPixels32(new[] { input, input, input, input });
            source.Apply();
            GL.sRGBWrite = false;
            Graphics.Blit(source, target, material, pass);
            RenderTexture.active = target;
            pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 actual = pixel.GetPixel(0, 0);
            bool notGray = colorTolerance > 0 && (actual.r != actual.g || actual.g != actual.b);
            if (notGray || Math.Abs(actual.r - expected.r) > colorTolerance ||
                Math.Abs(actual.g - expected.g) > colorTolerance || Math.Abs(actual.b - expected.b) > colorTolerance ||
                actual.a != expected.a)
                throw new InvalidOperationException("Unexpected " + label + " pixel: " + actual + ", expected " + expected);
            Debug.Log("UNITY_IMAGE_EFFECT_BUILTIN_PIXEL " + label + " RGBA=" +
                actual.r + "," + actual.g + "," + actual.b + "," + actual.a);
        }
        finally
        {
            RenderTexture.active = previous;
            GL.sRGBWrite = previousSrgbWrite;
            RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(pixel);
            UnityEngine.Object.DestroyImmediate(source);
        }
    }
}
