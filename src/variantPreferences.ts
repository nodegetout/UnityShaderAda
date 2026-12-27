import {realpath} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {enclosingWorkspace, findUnityProject} from './editor';
import type {VariantSelections} from './variantGroups';

const canonical = (directory: string) => realpath(directory).catch(() => directory);

export async function variantProjectScope(file: string, workspaceRoots: readonly string[]) {
    const directory = dirname(resolve(file));
    const local = await findUnityProject(directory);
    if (local) return canonical(local.root);
    const physical = await canonical(directory);
    const linked = physical !== directory ? await findUnityProject(physical) : undefined;
    if (linked) return canonical(linked.root);
    const workspace = enclosingWorkspace(directory, workspaceRoots);
    if (workspace) return canonical(workspace);
    return enclosingWorkspace(physical, await Promise.all(workspaceRoots.map(canonical))) ?? physical;
}

export class VariantKeywordPreferences {
    private readonly contexts = new Map<string, {project: string; selections: VariantSelections | null}>();

    get size() {
        return this.contexts.size;
    }

    get(passId: string) {
        return this.contexts.get(passId)?.selections;
    }

    project(passId: string) {
        return this.contexts.get(passId)?.project;
    }

    set(passId: string, project: string, selections: VariantSelections | null) {
        this.contexts.set(passId, {project, selections});
    }

    resetProject(project: string) {
        let reset = 0;
        for (const context of this.contexts.values()) {
            if (context.project !== project || !context.selections || !Object.keys(context.selections).length) continue;
            context.selections = {};
            reset++;
        }
        return reset;
    }
}
