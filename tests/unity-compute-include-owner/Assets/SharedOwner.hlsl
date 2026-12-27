#ifndef OWNER_VALUE
#error SharedOwner requires an explicit kernel owner value
#endif
uint ReadOwner() { return OWNER_VALUE; }
