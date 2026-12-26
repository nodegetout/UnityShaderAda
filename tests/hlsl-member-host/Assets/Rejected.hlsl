// Intentionally invalid candidates to ensure fields are not inferred.
struct FirstData { float onlyFirst; };
struct SecondData { float onlySecond; };

float RejectUnindexedArray()
{
    FirstData arrayValues[2];
    return arrayValues.onlyFirst;
}

float RejectAmbiguousReceiver()
{
    FirstData duplicate;
    SecondData duplicate;
    return duplicate.onlyFirst;
}
