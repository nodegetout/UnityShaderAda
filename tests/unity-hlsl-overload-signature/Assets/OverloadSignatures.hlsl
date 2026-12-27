#ifndef ADA_OVERLOAD_SIGNATURES_INCLUDED
#define ADA_OVERLOAD_SIGNATURES_INCLUDED

/** @brief Reads the vector tone.
 * @param vectorTone Tone with two components.
 */
float SelectTone(float2 vectorTone) { return 15.0f + vectorTone.y; }

/** @brief Reads the scalar tone.
 * @param scalarTone Floating-point tone.
 */
float SelectTone(float scalarTone) { return 28.0f + scalarTone; }

/** @brief Reads the lane tone.
 * @param laneTone Unsigned lane number.
 */
float SelectTone(uint laneTone) { return 42.0f + laneTone; }

/** @brief Scales a vector tone.
 * @param vectorTone Tone with two components.
 * @param scale Scale applied to the vector tone.
 */
float SelectPartial(float2 vectorTone, float scale) { return 50.0f + vectorTone.y * scale; }

/** @brief Scales a scalar tone.
 * @param scalarTone Floating-point tone.
 * @param scale Scale applied to the scalar tone.
 */
float SelectPartial(float scalarTone, float scale) { return 60.0f + scalarTone * scale; }

float SelectWithDefault(float value, float bias = 0.25f) { return value + bias; }
float SelectWithDefault(float2 vectorValue, float bias = 0.25f) { return vectorValue.y + bias; }

#endif
