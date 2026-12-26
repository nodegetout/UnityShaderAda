#ifndef ADA_METHOD_FIELDS_INCLUDED
#define ADA_METHOD_FIELDS_INCLUDED

struct MethodPayload
{
    float tone;
    float weight;

    float Read(float scale)
    {
        return tone * scale + weight;
    }

    float Shadow(float tone)
    {
        return tone + weight;
    }

    float Block(float scale)
    {
        float baseTone = tone;
        {
            float tone = scale;
            baseTone += tone;
        }
        return baseTone + tone;
    }
};

#endif
