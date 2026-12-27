import { readdir, stat } from 'node:fs/promises';
import * as path from 'node:path';
import { includeSearchRoots, packageRoot, resolvedPackageNames } from './includes';

async function children(directory: string, partialName: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  const results = await Promise.all(entries.filter(entry => entry.name.startsWith(partialName)).map(async entry => {
    const info = entry.isSymbolicLink() ? await stat(path.join(directory, entry.name)).catch(() => undefined) : entry;
    if (info?.isDirectory()) {
      return entry.name + '/';
    }
    return info?.isFile() ? entry.name : undefined;
  }));
  return results.filter(name => name !== undefined);
}

export async function completeInclude(
  prefix: string,
  sourcePath: string,
  projectRoot: string,
  editorIncludes?: string,
  extraPaths: readonly string[] = [],
): Promise<string[]> {
  const include = prefix.replace(/\\/g, '/');
  if (path.isAbsolute(include) || path.win32.isAbsolute(include)) {
    return [];
  }

  const segments = include.split('/');
  const partialName = segments.pop() ?? '';
  const [kind, name, ...subdirectories] = segments;
  let results: string[];

  if (kind === 'Packages') {
    if (segments.includes('..')) {
      return [];
    }
    if (segments.length === 1) {
      const names = await resolvedPackageNames(projectRoot, partialName, editorIncludes);
      return names.map(packageName => packageName + '/').sort();
    }
    const root = await packageRoot(projectRoot, name, editorIncludes);
    results = root ? await children(path.join(root, ...subdirectories), partialName) : [];
  } else if (kind === 'Assets') {
    if (segments.includes('..')) {
      return [];
    }
    results = await children(path.join(projectRoot, ...segments), partialName);
  } else {
    const roots = includeSearchRoots(sourcePath, segments.join('/'), editorIncludes, extraPaths);
    results = (await Promise.all(roots.map(root => children(path.join(root, ...segments), partialName)))).flat();
    if (segments.length === 0) {
      results = results.filter(name => name !== 'Assets/' && name !== 'Packages/');
      for (const root of ['Assets', 'Packages']) {
        if (root.startsWith(partialName)
          && await stat(path.join(projectRoot, root)).then(info => info.isDirectory(), () => false)) {
          results.push(root + '/');
        }
      }
    }
  }

  return [...new Set(results)].sort();
}
