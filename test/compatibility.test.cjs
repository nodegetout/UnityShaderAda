const assert = require('node:assert/strict');
const { mkdir, mkdtemp, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { compatibilityIssues } = require('../out/compatibility');

test('checks versioned directives only in a confirmed compatibility context', async (context) => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'unity-compatibility-'));
  context.after(() => rm(projectRoot, { recursive: true, force: true }));
  const source = `Shader "Example/Mixed" {
    SubShader {
      Tags { "RenderPipeline" = "UniversalPipeline" }
      Pass {
        HLSLPROGRAM
        // #pragma multi_compile _ _FORWARD_PLUS
        #pragma multi_compile_fragment _ _FORWARD_PLUS
        #pragma shader_feature_local _FORWARD_PLUS
        ENDHLSL
      }
    }
    SubShader {
      Tags { "RenderPipeline" = "HDRenderPipeline" }
      Pass {
        HLSLPROGRAM
        #pragma multi_compile _ _FORWARD_PLUS
        ENDHLSL
      }
    }
    SubShader {
      CGPROGRAM
      /* #pragma surface Commented Lambert */
      #pragma surface Surface Lambert
      ENDCG
    }
  }`;

  assert.deepEqual(await compatibilityIssues(source, projectRoot, '6000.1.0f1'), []);

  const packages = join(projectRoot, 'Packages');
  await mkdir(packages);
  const lockPath = join(packages, 'packages-lock.json');
  const urp = { source: 'registry', url: 'https://packages.unity.com', version: '17.0.3' };
  const writeLock = () => writeFile(lockPath, JSON.stringify({
    dependencies: { 'com.unity.render-pipelines.universal': urp },
  }));

  await writeLock();
  assert.deepEqual(await compatibilityIssues(source, projectRoot, '6000.0.0f1'), []);

  urp.version = '17.1.2';
  await writeLock();
  const warnings = await compatibilityIssues(source, projectRoot, '6000.1.0f1');
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].severity, 'warning');
  assert.equal(warnings[0].offset, source.indexOf('_FORWARD_PLUS', source.indexOf('multi_compile_fragment')));
  assert.equal(source.slice(warnings[0].offset, warnings[0].offset + warnings[0].length), '_FORWARD_PLUS');

  urp.source = 'builtin';
  delete urp.url;
  await writeLock();
  assert.deepEqual(await compatibilityIssues(source, projectRoot, '6000.1.0f1'), warnings);

  urp.source = 'local';
  await writeLock();
  const errors = await compatibilityIssues(source, projectRoot, '7000.0.0b1');
  assert.equal(errors.length, 1);
  assert.equal(errors[0].severity, 'error');
  assert.equal(errors[0].offset, source.indexOf('#pragma surface Surface'));
  assert.equal(source.slice(errors[0].offset, errors[0].offset + errors[0].length), '#pragma surface');
});
