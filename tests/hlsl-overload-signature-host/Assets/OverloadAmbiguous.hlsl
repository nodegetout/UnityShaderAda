float KeepCandidates(float2 vectorInput) { return vectorInput.x; }
float KeepCandidates(uint integerInput) { return (float)integerInput; }

float ShowCandidates() { return KeepCandidates(ExternalInput()); }
