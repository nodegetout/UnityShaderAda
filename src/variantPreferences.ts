import {realpath} from 'node:fs/promises';
import {dirname, isAbsolute, relative, resolve, sep} from 'node:path';
import {findUnityProject} from './editor';
import type {VariantSelections} from './variantGroups';

const canonical = (directory: string) => realpath(directory).catch(() => directory);

function enclosingWorkspace(directory: string, workspaceRoots: readonly string[]) {
    return workspaceRoots.map(root => resolve(root)).filter(root => {
        const child = relative(root, directory);
        return child !== '..' && !child.startsWith('..' + sep) && !isAbsolute(child);
    }).sort((left, right) => right.length - left.length)[0];
}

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
