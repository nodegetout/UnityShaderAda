using System;
using System.Collections.Generic;
using System.Reflection;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class ComputeImportApiSmoke
{
    public static void Run()
    {
        try
        {
            if (SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal)
                throw new InvalidOperationException("This import API probe requires Metal.");

            ReportApi(typeof(ShaderUtil), BindingFlags.Public | BindingFlags.Static);
            ReportApi(typeof(ComputeShader), BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly);
            Probe("Valid", false, "First", "Second", "Absent");
            Probe("BadSibling", false, "Good", "Bad", "Good");
            Probe("BadSiblingSupport", true, "Good", "Bad", "Good");
            Probe("MissingEntry", false, "Good", "Missing");
            Probe("MissingEntrySupport", true, "Good", "Missing");
            Probe("BrokenPragma", false, "Good");
            Debug.Log("UNITY_COMPUTE_IMPORT_API_PASS " + Application.unityVersion + " Metal");
            EditorApplication.Exit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            EditorApplication.Exit(1);
        }
    }

    private static void ReportApi(Type type, BindingFlags flags)
    {
        var names = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var method in type.GetMethods(flags))
        {
            if (type == typeof(ComputeShader) || method.Name.IndexOf("Compute", StringComparison.Ordinal) >= 0 ||
                method.Name.IndexOf("Kernel", StringComparison.Ordinal) >= 0)
                names.Add(method.ToString());
        }
        foreach (string name in names)
            Debug.Log($"UNITY_COMPUTE_IMPORT_API_PUBLIC {type.Name} {name}");
    }

    private static void Probe(string asset, bool checkSupport, params string[] kernelNames)
    {
        string path = "Assets/" + asset + ".compute";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(path);
        Debug.Log($"UNITY_COMPUTE_IMPORT_API_ASSET {asset} loaded={shader != null}");
        if (shader == null)
            return;

        ReadMessages(asset, "imported", shader);
        foreach (string kernelName in kernelNames)
        {
            bool exists = shader.HasKernel(kernelName);
            Debug.Log($"UNITY_COMPUTE_IMPORT_API_KERNEL {asset} {kernelName} exists={exists}");
            ReadMessages(asset, kernelName + ".HasKernel", shader);
            if (!exists)
                continue;

            try
            {
                int kernel = shader.FindKernel(kernelName);
                Debug.Log($"UNITY_COMPUTE_IMPORT_API_INDEX {asset} {kernelName} index={kernel}");
                ReadMessages(asset, kernelName + ".FindKernel", shader);
                if (kernel >= 0)
                {
                    if (checkSupport)
                    {
                        var isSupported = typeof(ComputeShader).GetMethod("IsSupported",
                            BindingFlags.Public | BindingFlags.Instance, null, new[] { typeof(int) }, null);
                        object supported = isSupported?.Invoke(shader, new object[] { kernel });
                        Debug.Log($"UNITY_COMPUTE_IMPORT_API_SUPPORT {asset} {kernelName} supported={supported ?? "unavailable"}");
                        ReadMessages(asset, kernelName + ".IsSupported", shader);
                    }
                    shader.GetKernelThreadGroupSizes(kernel, out uint x, out uint y, out uint z);
                    Debug.Log($"UNITY_COMPUTE_IMPORT_API_GROUP {asset} {kernelName} threads={x},{y},{z}");
                }
            }
            catch (Exception error)
            {
                Debug.Log($"UNITY_COMPUTE_IMPORT_API_EXCEPTION {asset} {kernelName} {error.GetType().Name} {OneLine(error.Message)}");
            }
            ReadMessages(asset, kernelName + ".GetKernelThreadGroupSizes", shader);
        }
    }

    private static void ReadMessages(string asset, string phase, ComputeShader shader)
    {
        var messages = ShaderUtil.GetComputeShaderMessages(shader);
        Debug.Log($"UNITY_COMPUTE_IMPORT_API_COUNT {asset} {phase} count={messages.Length}");
        foreach (var message in messages)
        {
            Debug.Log($"UNITY_COMPUTE_IMPORT_API_MESSAGE {asset} {phase} {message.severity} {message.platform} " +
                $"file={message.file} line={message.line} message={OneLine(message.message)} details={OneLine(message.messageDetails)}");
        }
    }

    private static string OneLine(string value)
    {
        return string.IsNullOrEmpty(value) ? "<empty>" : value.Replace('\r', ' ').Replace('\n', ' ');
    }
}
