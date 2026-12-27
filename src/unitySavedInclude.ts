/** Automatic compilation only targets a unique owner or the selected context. */
export function unitySavedIncludeOwner<T extends {id: string}>(owners: readonly T[], selected?: string): T | undefined {
    if (selected !== undefined) return owners.find(owner => owner.id === selected);
    if (owners.length === 1) return owners[0];
}
