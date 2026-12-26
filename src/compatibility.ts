import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

interface CompatibilityIssue {
  offset: number;
  length: number;
  message: string;
  severity: 'error' | 'warning';
}

interface ShaderLabBlock {
  kind: string;
  pipeline?: string;
  programs: ShaderProgram[];
}

interface ShaderProgram {
  offset: number;
  code: string;
}

async function hasUrp17_1(projectRoot: string): Promise<boolean> {
  try {
    const lockPath = join(projectRoot, 'Packages', 'packages-lock.json');
    const lock = JSON.parse(await readFile(lockPath, 'utf8'));
    const urp = lock?.dependencies?.['com.unity.render-pipelines.universal'];
    const isOfficialPackage = urp?.source === 'builtin'
      || (urp?.source === 'registry' && urp.url === 'https://packages.unity.com');
    return isOfficialPackage
      && typeof urp.version === 'string'
      && /^17\.1\.\d+$/.test(urp.version);
  } catch {
    return false;
  }
}

function urpPrograms(source: string): ShaderProgram[] {
  const tokens = source.matchAll(/^[ \t]*(?:CG|HLSL)(?:PROGRAM|INCLUDE)\b[\s\S]*?^[ \t]*END(?:CG|HLSL)\b|"(?:\\.|[^"\\\r\n])*"|[A-Za-z_]\w*|[{}=]/gm);
  const blocks: ShaderLabBlock[] = [];
  const programs: ShaderProgram[] = [];
  let previousToken = '';
  let precedingToken = '';
  let subShader: ShaderLabBlock | undefined;

  for (const token of tokens) {
    const value = token[0];
    const parent = blocks.at(-1);
    if (value === '{') {
      const kind = precedingToken === 'Shader' && previousToken.startsWith('"')
        ? 'Shader' : previousToken;
      const block: ShaderLabBlock = { kind, programs: [] };
      blocks.push(block);
      if (block.kind === 'SubShader' && parent?.kind === 'Shader') {
        subShader = block;
      }
    } else if (value === '}') {
      const block = blocks.pop();
      if (block && block === subShader) {
        if (block.pipeline === '"UniversalPipeline"') {
          programs.push(...block.programs);
        }
        subShader = undefined;
      }
    } else if (subShader && parent?.kind === 'Tags' && blocks.at(-2) === subShader
      && precedingToken === '"RenderPipeline"' && previousToken === '=' && value.startsWith('"')) {
      subShader.pipeline = subShader.pipeline === undefined ? value : '';
    } else if (subShader && /^[ \t]*(?:CG|HLSL)(?:PROGRAM|INCLUDE)\b/.test(value)) {
      subShader.programs.push({ offset: token.index, code: value });
    }
    precedingToken = previousToken;
    previousToken = value;
  }

  return programs;
}

export async function compatibilityIssues(
  source: string,
  projectRoot: string,
  version: string,
): Promise<CompatibilityIssue[]> {
  // Blank comments while preserving line breaks and UTF-16 diagnostic offsets.
  const code = source.replace(/"(?:\\.|[^"\\\r\n])*"|\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)/g,
    (token) => token.startsWith('/') ? token.replace(/[^\r\n]/g, ' ') : token);
  const issues: CompatibilityIssue[] = [];

  if (/^(?:7|7000)\.\d+(?:\.|$)/.test(version)) {
    for (const match of code.matchAll(/^[ \t]*(#[ \t]*pragma[ \t]+surface)\b/gm)) {
      issues.push({
        offset: match.index + match[0].length - match[1].length,
        length: match[1].length,
        message: 'Surface Shaders are unsupported in Unity 7.',
        severity: 'error',
      });
    }
  }

  const programs = code.includes('_FORWARD_PLUS') ? urpPrograms(code) : [];
  if (programs.length && await hasUrp17_1(projectRoot)) {
    for (const program of programs) {
      const pragmas = program.code.matchAll(/^[ \t]*#[ \t]*pragma[ \t]+multi_compile(?:_(?:vertex|fragment|hull|domain|geometry|raytracing))?[ \t]+([^\r\n]+)/gm);
      for (const pragma of pragmas) {
        const keywords = pragma[1];
        for (const keyword of keywords.matchAll(/(?:^|[ \t])(_FORWARD_PLUS)(?=$|[ \t])/g)) {
          issues.push({
            offset: program.offset + pragma.index + pragma[0].length - keywords.length
              + keyword.index + keyword[0].length - keyword[1].length,
            length: keyword[1].length,
            message: '_FORWARD_PLUS is deprecated in URP 17.1. Use _CLUSTER_LIGHT_LOOP.',
            severity: 'warning',
          });
        }
      }
    }
  }

  return issues.sort((first, second) => first.offset - second.offset);
}
