/// @brief Include brightness uses *literal* [tint].
/// @param amount Brightness input amount.
/// @return Adjusted brightness.
float ApplyBrightness(float amount)
{
    return amount * 0.5;
}

//! @brief Scalar overload calibrates contrast.
//! @param scalarValue Contrast scalar input.
//! @return Calibrated scalar.
float Calibrate(float scalarValue)
{
    return scalarValue;
}

/**
 * \brief Vector overload calibrates channels.
 * \param [in] vectorValue Contrast channel inputs.
 * \return Calibrated channels.
 */
float2 Calibrate(float2 vectorValue)
{
    return vectorValue;
}
