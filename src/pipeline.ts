import { readFile, readdir } from 'node:fs/promises';
import * as path from 'node:path';
import { readEditorVersion } from './editor';
import { builtInPackageDirectories, resolveInclude } from './includes';

const PIPELINE_SCRIPTS = [
  ['URP', 'com.unity.render-pipelines.universal/Runtime/Data/UniversalRenderPipelineAsset.cs.meta'],
  ['HDRP', 'com.unity.render-pipelines.high-definition/Runtime/RenderPipeline/HDRenderPipelineAsset.cs.meta'],
] as const;

type AssetReference = string | null | undefined;

interface AssetSearch {
  references: string;
  expiresAt: number;
  paths: Promise<Map<string, string>>;
}

const assetSearches = new Map<string, AssetSearch>();
const ASSET_SEARCH_INTERVAL = 30_000;

async function readText(file: string): Promise<string | undefined> {
  return readFile(file, 'utf8').catch(() => undefined);
}

function reference(value: string | undefined): AssetReference {
  const guid = /\bguid:\s*([a-f\d]{32})\b/i.exec(value ?? '')?.[1]?.toLowerCase();
  if (guid && !/^0+$/.test(guid)) {
    return guid;
  }
  return /\bfileID:\s*0\s*[,}]/.test(value ?? '') ? null : undefined;
}

function metaGuid(contents: string | undefined): string | undefined {
  return /^guid:[ \t]*([a-f\d]{32})[ \t]*$/im.exec(contents ?? '')?.[1]?.toLowerCase();
}

function qualityLevels(contents: string): { name: string; asset: AssetReference }[] {
  const levels: { name: string; asset: AssetReference }[] = [];
  const lines = contents.split(/\r?\n/);
  const start = lines.findIndex(line => /^  m_QualitySettings:\s*$/.test(line));
  if (start < 0) {
    return levels;
  }
  let level: (typeof levels)[number] | undefined;
  for (const line of lines.slice(start + 1)) {
    if (/^  \w/.test(line)) {
      break;
    }
    if (/^  -(?:\s|$)/.test(line)) {
      level = { name: 'Level ' + (levels.length + 1), asset: undefined };
      levels.push(level);
    }
    if (level) {
      const field = /^(?: {4}| {2}- )(name|customRenderPipeline):\s*(.*)$/.exec(line);
      if (field?.[1] === 'name') {
        level.name = field[2].trim().replace(/^(["'])(.*)\1$/, '$2') || level.name;
      } else if (field?.[1] === 'customRenderPipeline') {
        level.asset = reference(field[2]);
      }
    }
  }
  return levels;
}

async function findAssets(projectRoot: string, wanted: Set<string>): Promise<Map<string, string>> {
  const assets = new Map<string, string>();
  const directories = [path.join(projectRoot, 'Assets')];
  while (directories.length && assets.size < wanted.size) {
    const directory = directories.pop()!;
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        directories.push(file);
      } else if (entry.isFile() && entry.name.endsWith('.asset.meta')) {
        const guid = metaGuid(await readText(file));
        if (guid && wanted.has(guid)) {
          assets.set(guid, file);
        }
      }
    }
  }
  return assets;
}

function getAssets(projectRoot: string, references: Set<string>): Promise<Map<string, string>> {
  const key = [...references].sort().join(',');
  const existing = assetSearches.get(projectRoot);
  if (existing?.references === key && existing.expiresAt > Date.now()) {
    return existing.paths;
  }
  const paths = findAssets(projectRoot, references);
  assetSearches.set(projectRoot, { references: key, paths, expiresAt: Date.now() + ASSET_SEARCH_INTERVAL });
  return paths;
}

async function readPipelineScripts(projectRoot: string, editorIncludes?: string): Promise<Map<string, string>> {
  const scripts = new Map<string, string>();
  await Promise.all(PIPELINE_SCRIPTS.map(async ([name, file]) => {
    const projectFile = await resolveInclude('Packages/' + file, projectRoot, projectRoot, editorIncludes);
    const editorFiles = editorIncludes
      ? builtInPackageDirectories(editorIncludes).map(root => path.join(root, file))
      : [];
    for (const script of new Set(projectFile ? [projectFile] : editorFiles)) {
      const guid = script && metaGuid(await readText(script));
      if (guid) {
        scripts.set(guid, name);
      }
    }
  }));
  return scripts;
}

export async function readPipelineConfiguration(projectRoot: string, editorIncludes?: string) {
  const settings = path.join(projectRoot, 'ProjectSettings');
  const [graphics, quality, editor] = await Promise.all([
    readText(path.join(settings, 'GraphicsSettings.asset')),
    readText(path.join(settings, 'QualitySettings.asset')),
    readEditorVersion(projectRoot).catch(() => undefined),
  ]);
  const defaultAsset = reference(
    /^  (?:m_CustomRenderPipeline|m_DefaultRenderPipeline):\s*(.*)$/m.exec(graphics ?? '')?.[1],
  );
  const levels = qualityLevels(quality ?? '');
  const references = new Set([defaultAsset, ...levels.map(level => level.asset)]
    .filter((asset): asset is string => typeof asset === 'string'));
  const labels = new Map<string, string>();
  let hasHdrp = false;
  if (references.size) {
    const [assets, scripts] = await Promise.all([
      getAssets(projectRoot, references),
      readPipelineScripts(projectRoot, editorIncludes),
    ]);
    await Promise.all([...references].map(async guid => {
      const meta = assets.get(guid);
      const verifiedMeta = meta && metaGuid(await readText(meta)) === guid;
      const asset = meta && verifiedMeta ? await readText(meta.slice(0, -'.meta'.length)) : undefined;
      if (!asset || !meta) {
        labels.set(guid, 'unresolved asset ' + guid);
        return;
      }
      const scriptGuid = reference(/^  m_Script:\s*(.*)$/m.exec(asset)?.[1]);
      const pipeline = typeof scriptGuid === 'string' ? scripts.get(scriptGuid) : undefined;
      if (pipeline === 'HDRP') hasHdrp = true;
      const name = path.basename(meta, '.asset.meta');
      labels.set(guid, pipeline ? pipeline + ' (' + name + ')' : 'unidentified SRP (' + name + ', ' + guid + ')');
    }));
  }
  const editorMajor = Number(/^\d+/.exec(editor ?? '')?.[0]);
  const unassigned = editorMajor > 0 && editorMajor < 7000 ? 'Built-in' : 'no asset assigned';
  const graphicsLabel = defaultAsset === undefined ? 'unknown' :
    defaultAsset === null ? unassigned : labels.get(defaultAsset);
  const summary = ['Graphics default — ' + graphicsLabel];
  for (const level of levels) {
    const label = typeof level.asset === 'string' ? labels.get(level.asset) :
      level.asset === null ? 'Graphics default' : 'unknown';
    summary.push(level.name + ' — ' + label);
  }
  return { summary: summary.join(' · '), hasHdrp };
}

export async function readPipelineContext(projectRoot: string, editorIncludes?: string): Promise<string> {
  return (await readPipelineConfiguration(projectRoot, editorIncludes)).summary;
}
