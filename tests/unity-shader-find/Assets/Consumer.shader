Shader "Hidden/UnityShaderAda/NameConsumer"
{
    SubShader
    {
        UsePass "Hidden/UnityShaderAda/NameSource/FORWARD"
    }
    Fallback "Hidden/UnityShaderAda/NameSource"
}
