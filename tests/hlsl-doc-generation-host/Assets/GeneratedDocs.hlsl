#ifndef ADA_GENERATED_DOCS
#define ADA_GENERATED_DOCS

//
float GeneratedTone(float intensity, float bias)
{
    return intensity + bias;
}

struct GeneratedData
{
    //
    float weight;
};

//
static const float GeneratedGain = 0.5;

// Inline shorthand must stay plain.
float InlineControl(float intensity) { return intensity; } //

/// <summary>Scales the illumination.</summary>
/// <param name="intensity">Incoming illumination.</param>
/// <returns>Scaled illumination.</returns>
float XmlTone(float intensity)
{
    return intensity * GeneratedGain;
}

/// @brief Shifts the illumination.
/// @param intensity Incoming intensity for shifting.
/// @return Shifted illumination.
float DoxygenTone(float intensity)
{
    return intensity + GeneratedGain;
}

#endif
