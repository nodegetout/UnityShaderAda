const {spawnSync} = require('node:child_process');
const {mkdirSync, mkdtempSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const temp = mkdtempSync(join(tmpdir(), 'ada-tags-format-'));
const code = process.env.VSCODE_EXECUTABLE || '/Applications/Visual Studio Code.app/Contents/MacOS/Code';
const extension = resolve(process.argv[2] || join(__dirname, '../..'));
const project = join(temp, 'project');
const env = {...process.env};
delete env.ELECTRON_RUN_AS_NODE;

try {
    mkdirSync(join(project, 'Assets'), {recursive: true});
    writeFileSync(join(project, 'Assets', 'Tags.shader'), [
        'Shader "Fixture/TagsFormat" {',
        '  SubShader {',
        '    Tags {',
        '      "Queue" = "Geometry"',
        '      "RenderType" = "Opaque"',
        '    }',
        '    Pass {',
        '      Tags {',
        '        "LightMode" = "Always"',
        '      }',
        '      HLSLPROGRAM',
        '        Tags {',
        '          "ProgramOnly" = "Keep"',
        '        }',
        '      ENDHLSL',
        '    }',
        '    Pass {',
        '      Tags {',
        '        "Commented" = "Keep" // preserve this comment',
        '      }',
        '    }',
        '    Pass {',
        '      Tags {',
        '        "MissingEquals" "Keep"',
        '      }',
        '    }',
        '  }',
        '}',
        '',
    ].join('\r\n'));
    const result = spawnSync(code, [
        '--user-data-dir=' + join(temp, 'profile'),
        '--extensions-dir=' + join(temp, 'extensions'),
        '--disable-extensions', '--disable-updates', '--disable-workspace-trust',
        '--extensionDevelopmentPath=' + extension,
        '--extensionTestsPath=' + join(__dirname, 'tags-format.cjs'),
        project,
    ], {env, stdio: 'inherit', timeout: 120000});
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
} finally {
    rmSync(temp, {recursive: true, force: true});
}
