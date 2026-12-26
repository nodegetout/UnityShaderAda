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

struct WithArray
{
    FirstData elements[2][2];
};

struct WithUnknown
{
    MissingData nested;
};

float RejectPartialIndex(WithArray grid)
{
    return grid.elements[0].onlyFirst;
}

float RejectUnknownMember(WithUnknown holder)
{
    return holder.nested.onlyFirst;
}
