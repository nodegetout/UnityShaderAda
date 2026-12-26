#ifndef ADA_UNUSED_ASSIGNMENTS_INCLUDED
#define ADA_UNUSED_ASSIGNMENTS_INCLUDED

float Bump(inout float value)
{
    value += 0.25;
    return value;
}

float InspectAssignments(float input)
{
    float selected = 0.125;
    if (input > 0)
    {
        selected = input;
    }
    else
    {
        selected = -input;
    }
    float branchValue = selected;
    float kept = input;
    selected = 0.375;
    selected = Bump(kept);
    selected = 0.25;
    return branchValue + selected + kept;
}

#endif
