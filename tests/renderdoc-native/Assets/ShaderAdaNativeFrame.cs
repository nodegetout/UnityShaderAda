using UnityEngine;
using UnityEngine.Rendering;

[RequireComponent(typeof(Camera))]
public sealed class ShaderAdaNativeFrame : MonoBehaviour
{
    [SerializeField] private Shader fixtureShader;

    private Camera outputCamera;
    private Mesh quad;
    private Material red;
    private Material blue;
    private CommandBuffer frame;

    private void OnEnable()
    {
        if (fixtureShader == null)
        {
            Debug.LogError("Assign Hidden/UnityShaderAda/NativeRenderDocFixture in the Inspector.", this);
            return;
        }

        Debug.Log("UnityShaderAda native capture API: " + SystemInfo.graphicsDeviceType, this);
        outputCamera = GetComponent<Camera>();
        outputCamera.clearFlags = CameraClearFlags.SolidColor;
        outputCamera.backgroundColor = Color.black;
        outputCamera.allowHDR = false;
        outputCamera.allowMSAA = false;

        quad = new Mesh { name = "ShaderAda indexed fixture quad" };
        quad.vertices = new[]
        {
            new Vector3(-0.3f, -0.4f, 0f),
            new Vector3( 0.3f, -0.4f, 0f),
            new Vector3(-0.3f,  0.4f, 0f),
            new Vector3( 0.3f,  0.4f, 0f),
        };
        quad.triangles = new[] { 0, 1, 2, 2, 1, 3 };
        red = MakeMaterial("ShaderAda Red", -0.5f, new Vector4(1f, 0f, 0f, 1f));
        blue = MakeMaterial("ShaderAda Blue", 0.5f, new Vector4(0f, 0f, 1f, 1f));

        frame = new CommandBuffer { name = "UnityShaderAda native D3D11 fixture" };
        frame.SetRenderTarget(BuiltinRenderTextureType.CameraTarget);
        Draw("ShaderAda Red", red);
        Draw("ShaderAda Blue", blue);
        outputCamera.AddCommandBuffer(CameraEvent.AfterEverything, frame);
    }

    private Material MakeMaterial(string materialName, float offset, Vector4 color)
    {
        var material = new Material(fixtureShader) { name = materialName };
        material.SetFloat("_OffsetX", offset);
        material.SetVector("_Tint", color);
        return material;
    }

    private void Draw(string marker, Material material)
    {
        frame.BeginSample(marker);
        frame.DrawMesh(quad, Matrix4x4.identity, material, 0, 0);
        frame.EndSample(marker);
    }

    private void OnDisable()
    {
        if (frame != null)
        {
            outputCamera.RemoveCommandBuffer(CameraEvent.AfterEverything, frame);
            frame.Release();
            frame = null;
        }
        if (quad != null) Destroy(quad);
        if (red != null) Destroy(red);
        if (blue != null) Destroy(blue);
    }
}
