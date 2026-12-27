import { readFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export const workspaceProjectFilesRequest = 'unityShaderAda/workspaceProjectFiles';

export async function readEditorVersion(projectRoot: string): Promise<string | undefined> {
  const versionFile = join(projectRoot, 'ProjectSettings', 'ProjectVersion.txt');

  let contents: string;
  try {
    contents = await readFile(versionFile, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }

  for (const line of contents.split(/\r?\n/)) {
    const match = /^m_EditorVersion:[ \t]*(\S+)$/.exec(line.trim());
    if (match) {
      return match[1];
    }
  }

  return undefined;
}

export async function findUnityProject(directory: string) {
  for (let root = directory; ; root = dirname(root)) {
    const version = await readEditorVersion(root);
    if (version) return {root, version};
    if (dirname(root) === root) return;
  }
}

export function enclosingWorkspace(directory: string, workspaceRoots: readonly string[]) {
  return workspaceRoots.map(root => resolve(root)).filter(root => {
    const child = relative(root, directory);
    return child !== '..' && !child.startsWith('..' + sep) && !isAbsolute(child);
  }).sort((left, right) => right.length - left.length)[0];
}
