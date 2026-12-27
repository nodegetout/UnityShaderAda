import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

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
