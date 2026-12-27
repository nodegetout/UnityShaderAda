import { readFile, readdir, stat } from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageNamePattern = /^[a-z0-9][a-z0-9._-]*$/i;

interface LockedPackage {
  source?: string;
  version?: string;
  hash?: string;
}

async function isFile(file: string): Promise<boolean> {
  return stat(file).then(info => info.isFile(), () => false);
}

async function isDirectory(directory: string): Promise<boolean> {
  return stat(directory).then(info => info.isDirectory(), () => false);
}

async function readJson<T>(file: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch {
    return undefined;
  }
}

async function findFile(root: string, relative: string): Promise<string | undefined> {
  const file = path.resolve(root, relative);
  return await isFile(file) ? file : undefined;
}

function localPackageRoot(packages: string, version: unknown): string | undefined {
  if (typeof version !== 'string' || !version.startsWith('file:')) {
    return undefined;
  }
  try {
    if (version.startsWith('file://')) {
      return fileURLToPath(version);
    }
    return path.resolve(packages, decodeURIComponent(version.slice('file:'.length)));
  } catch {
    return undefined;
  }
}

async function cachedPackageRoot(
  projectRoot: string,
  name: string,
  locked: LockedPackage,
  allowOpaqueRegistryCache = true,
): Promise<string | undefined> {
  const cache = path.join(projectRoot, 'Library', 'PackageCache');
  if (locked.source === 'git' && typeof locked.hash === 'string' &&
      /^[a-f0-9]{12,64}$/i.test(locked.hash)) {
    const full = path.join(cache, name + '@' + locked.hash);
    const abbreviated = path.join(cache, name + '@' + locked.hash.slice(0, 12));
    if (await isDirectory(full)) {
      return full;
    }
    return await isDirectory(abbreviated) ? abbreviated : undefined;
  }

  if (locked.source !== 'registry' || typeof locked.version !== 'string' ||
      !/^\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/.test(locked.version)) {
    return undefined;
  }

  const versioned = path.join(cache, name + '@' + locked.version);
  if (await isDirectory(versioned)) {
    return versioned;
  }
  if (!allowOpaqueRegistryCache) {
    return undefined;
  }

  // Newer Unity versions use opaque suffixes for registry packages.
  const entries = await readdir(cache).catch(() => [] as string[]);
  const prefix = name + '@';
  const candidates = entries.filter(entry =>
    entry.startsWith(prefix) && /^[a-f0-9]{12,64}$/i.test(entry.slice(prefix.length)));
  const matches = await Promise.all(candidates.map(async directory => {
    const root = path.join(cache, directory);
    const manifest = await readJson<{ name?: string; version?: string }>(path.join(root, 'package.json'));
    return manifest?.name === name && manifest.version === locked.version ? root : undefined;
  }));
  const roots = matches.filter(root => root !== undefined);
  return roots.length === 1 ? roots[0] : undefined;
}

export function builtInPackageDirectories(editorIncludes: string): string[] {
  const editorData = path.dirname(editorIncludes);
  return [editorData, path.join(editorData, 'Resources')]
    .map(root => path.join(root, 'PackageManager', 'BuiltInPackages'));
}

export async function packageRoot(
  projectRoot: string,
  name: string,
  editorIncludes?: string,
): Promise<string | undefined> {
  if (!packageNamePattern.test(name)) {
    return undefined;
  }
  const packages = path.join(projectRoot, 'Packages');
  const embedded = path.join(packages, name);
  if (await isDirectory(embedded)) {
    return embedded;
  }

  const lockFile = path.join(packages, 'packages-lock.json');
  const lock = await readJson<{ dependencies?: Record<string, LockedPackage> }>(lockFile);
  const locked = lock?.dependencies?.[name];
  if (locked?.source === 'local') {
    return localPackageRoot(packages, locked.version);
  }
  if (locked?.source === 'builtin') {
    if (!editorIncludes || typeof locked.version !== 'string') {
      return undefined;
    }
    for (const directory of builtInPackageDirectories(editorIncludes)) {
      const root = path.join(directory, name);
      const manifest = await readJson<{ name?: string; version?: string }>(path.join(root, 'package.json'));
      if (manifest?.name === name && manifest.version === locked.version) return root;
    }
    return undefined;
  }
  if (locked) {
    return cachedPackageRoot(projectRoot, name, locked);
  }
  const manifest = await readJson<{ dependencies?: Record<string, string> }>(
    path.join(packages, 'manifest.json'),
  );
  const declared = manifest?.dependencies?.[name];
  const local = localPackageRoot(packages, declared);
  if (local || lock || await isFile(lockFile)) {
    return local;
  }
  return cachedPackageRoot(projectRoot, name, { source: 'registry', version: declared }, false);
}

export async function resolvedPackageNames(
  projectRoot: string,
  prefix: string,
  editorIncludes?: string,
): Promise<string[]> {
  const packages = path.join(projectRoot, 'Packages');
  const [entries, lock, manifest] = await Promise.all([
    readdir(packages).catch(() => [] as string[]),
    readJson<{ dependencies?: Record<string, LockedPackage> }>(path.join(packages, 'packages-lock.json')),
    readJson<{ dependencies?: Record<string, string> }>(path.join(packages, 'manifest.json')),
  ]);
  const names = new Set([
    ...entries,
    ...Object.keys(lock?.dependencies ?? {}),
    ...Object.keys(manifest?.dependencies ?? {}),
  ]);
  const candidates = [...names].filter(name => name.startsWith(prefix) && packageNamePattern.test(name));
  const resolved = await Promise.all(candidates.map(async name => {
    const root = await packageRoot(projectRoot, name, editorIncludes);
    return root && await isDirectory(root) ? name : undefined;
  }));
  return resolved.filter(name => name !== undefined);
}

export async function resolveInclude(
  specifier: string,
  sourcePath: string,
  projectRoot: string,
  editorIncludes?: string,
  extraPaths: readonly string[] = [],
): Promise<string | undefined> {
  const include = specifier.replace(/\\/g, '/');
  if (!include || path.isAbsolute(include) || path.win32.isAbsolute(include)) {
    return undefined;
  }
  if (include.startsWith('Assets/') || include.startsWith('Packages/')) {
    const [kind, name, ...segments] = include.split('/');
    if (!name || name === '.' || name === '..' || segments.includes('..')) {
      return undefined;
    }
    if (kind === 'Assets') {
      return findFile(projectRoot, include);
    }
    if (!segments.length) {
      return undefined;
    }
    const root = await packageRoot(projectRoot, name, editorIncludes);
    return root ? findFile(root, segments.join('/')) : undefined;
  }

  for (const root of includeSearchRoots(sourcePath, include, editorIncludes, extraPaths)) {
    const found = await findFile(root, include);
    if (found) return found;
  }
}

export function configuredIncludePaths(value: unknown, base: string): string[] {
  if (!Array.isArray(value)) return [];
  const paths = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== 'string' || !entry.trim() || entry.includes('\0')) continue;
    if (!path.isAbsolute(entry) && (path.win32.isAbsolute(entry) || /^[A-Za-z]:/.test(entry))) continue;
    paths.add(path.resolve(base, entry));
  }
  return [...paths];
}

export function includeSearchRoots(sourcePath: string, relative: string, editorIncludes?: string, extraPaths: readonly string[] = []) {
  const local = path.dirname(sourcePath);
  if (relative.split('/').includes('..')) return [local];
  return [...new Set([local, ...(editorIncludes ? [editorIncludes] : []), ...extraPaths])];
}
