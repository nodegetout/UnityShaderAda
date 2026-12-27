import {realpath} from 'node:fs/promises';
import {dirname, isAbsolute, relative, resolve, sep} from 'node:path';
import {findUnityProject} from './editor';
import type {VariantSelections} from './variantGroups';

export async function variantProjectScope(file: string, workspaceRoots: readonly string[]) {
    const directory = dirname(resolve(file));
    const unity = await findUnityProject(directory);
    const workspace = unity ? undefined : workspaceRoots.map(root => resolve(root))
        .filter(root => {
            const child = relative(root, directory);
            return child !== '..' && !child.startsWith('..' + sep) && !isAbsolute(child);
        }).sort((left, right) => right.length - left.length)[0];
    const root = unity?.root ?? workspace ?? directory;
    return realpath(root).catch(() => root);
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
