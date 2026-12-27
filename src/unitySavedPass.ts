export function unitySavedPass<T extends {name: string}>(passes: readonly T[], passName?: string): T | undefined {
    if (passes.length === 1) return passes[0];
    if (!passName) return;
    const name = passName.toUpperCase();
    const matches = passes.filter(pass => pass.name.toUpperCase() === name);
    if (matches.length === 1) return matches[0];
}
