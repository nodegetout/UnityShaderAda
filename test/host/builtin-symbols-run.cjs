const {existsSync} = require('node:fs');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../../tests/unity-live-host.cjs');

const project = resolve(process.argv[2] || '/Volumes/Workshop/UnityProjects/BuiltinExample');
const extension = resolve(process.argv[3] || join(__dirname, '../..'));
if (!existsSync(join(project, 'Assets/PlanarReflection/PlanarReflectionTest.shader'))) {
    throw new Error('BuiltinExample fixture shader was not found at ' + project);
}
runLiveHost(project, 'builtin-symbols.cjs', extension).catch(error => {
    console.error(error);
    process.exitCode = 1;
});
