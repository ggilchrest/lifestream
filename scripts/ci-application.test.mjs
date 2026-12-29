import { test } from 'node:test';
import { runFiles } from './ci-application-runner.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classify, verifySelection, verifyBuildAssets, dependencyCacheKey, serviceFiles } from './ci-application.mjs';

test('selection refuses empty, narrowed, expanded and duplicate manifests', () => {
  assert.deepEqual(verifySelection(['a', 'b'], ['b', 'a']), ['a', 'b']);
  for (const [expected, actual] of [[[], []], [['a'], []], [['a', 'b'], ['a']], [['a'], ['a', 'b']], [['a', 'a'], ['a']], [['a'], ['a', 'a']]]) {
    assert.throws(() => verifySelection(expected, actual), /manifest mismatch/);
  }
});

test('shadow routing retains full coverage for uncertain or shared changes', () => {
  assert.equal(classify('M\0README.md\0'), 'docs-candidate');
  for (const change of [undefined, '', 'M\0README.md', 'D\0README.md\0', 'R100\0README.md\0docs/readme.md\0', 'M\0README.md\0M\0pnpm-lock.yaml\0', 'M\0packages/contracts/src/index.ts\0', 'M\0unknown\0']) {
    assert.equal(classify(change), 'full', JSON.stringify(change));
  }
});

test('build asset verification fails missing, stale and unequal source-owned output', t => {
  const root = mkdtempSync(join(tmpdir(), 'application-assets-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path, content = 'fixture') => {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  for (const path of ['apps/server/src/config/profiles', 'apps/server/dist/config/profiles',
    'packages/contracts/src/schemas', 'packages/contracts/dist/schemas']) put(`${path}/a.json`);
  for (const path of ['packages/storage-sqlite/src/migrations', 'packages/storage-sqlite/dist/migrations']) put(`${path}/a.sql`);
  put('apps/control-web/vad-bundle.js');
  assert.throws(() => verifyBuildAssets(root), /ENOENT/);
  put('apps/server/dist/index.js');
  assert.equal(verifyBuildAssets(root).length, 5);
  put('packages/contracts/dist/schemas/a.json', 'stale bytes');
  assert.throws(() => verifyBuildAssets(root), /Build asset differs/);
  put('packages/contracts/dist/schemas/a.json');
  put('packages/contracts/dist/schemas/stale.json');
  assert.throws(() => verifyBuildAssets(root), /manifest mismatch/);
});

test('dependency cache identity changes with lock, manifests, platform and toolchain pins', t => {
  const root = mkdtempSync(join(tmpdir(), 'application-cache-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path, content) => {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  put('.node-version', '24.14.1');
  put('pnpm-lock.yaml', 'lock');
  put('pnpm-workspace.yaml', 'workspace');
  put('package.json', '{}');
  put('packages/a/package.json', '{}');
  const tool = { platform: 'linux', arch: 'x64', node: '24.14.1', pnpm: '10.0.0' };
  const initial = dependencyCacheKey(root, tool);
  assert.equal(dependencyCacheKey(root, tool), initial);
  put('packages/a/node_modules/ignored/package.json', '{"ignored":true}');
  put('packages/a/src/main.rs', '// source is never cached as compiled output');
  assert.equal(dependencyCacheKey(root, tool), initial);
  put('pnpm-lock.yaml', 'new-lock');
  assert.notEqual(dependencyCacheKey(root, tool), initial);
  put('pnpm-lock.yaml', 'lock');
  put('packages/a/package.json', '{"dependencyChanged":true}');
  assert.notEqual(dependencyCacheKey(root, tool), initial);
  put('packages/a/package.json', '{}');
  assert.notEqual(dependencyCacheKey(root, { ...tool, arch: 'arm64' }), initial);
  assert.notEqual(dependencyCacheKey(root, { ...tool, platform: 'darwin' }), initial);
  assert.throws(() => dependencyCacheKey(root, { ...tool, node: '24.14.2' }), /toolchain/);
  assert.throws(() => dependencyCacheKey(root, { ...tool, pnpm: '11.0.0' }), /toolchain/);
});

test('a failed file with live handles times out without suppressing the next file', async t => {
  const root = mkdtempSync(join(tmpdir(), 'application-ci-timeout-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'hang.test.mjs'), "import {test} from 'node:test';test('hang',()=>{setInterval(()=>{},100);throw Error('synthetic');});");
  writeFileSync(join(root, 'later.test.mjs'), "import {test} from 'node:test';test('later',()=>{});");
  writeFileSync(join(root, 'empty.test.mjs'), '// no registered cases');
  const results = await runFiles(['hang.test.mjs', 'later.test.mjs', 'empty.test.mjs'], { cwd: root, concurrency: 1, timeoutMs: 3000 });
  assert.deepEqual(results.map(({ file, status, timedOut }) => ({ file, status, timedOut })), [
    { file: 'hang.test.mjs', status: 'fail', timedOut: true },
    { file: 'later.test.mjs', status: 'pass', timedOut: false },
    { file: 'empty.test.mjs', status: 'fail', timedOut: false },
  ]);
  assert.equal(results[1].counts.passed, 1);
  assert.ok(results[1].cases.some(row => row.name === 'later' && row.status === 'pass'));
});

test('public runner defaults to transform mode for selected TypeScript and preserves explicit strip control', async t => {
  const root = mkdtempSync(join(tmpdir(), 'application-ci-types-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'parameter.test.ts'), "import {test} from 'node:test'; class Box { constructor(readonly value:number){} } test('actual transform',()=>{if(new Box(2).value!==2)throw Error('bad');});");
  assert.equal((await runFiles(['parameter.test.ts'], { cwd: root }))[0].status, 'pass');
  assert.equal((await runFiles(['parameter.test.ts'], { cwd: root, typeMode: 'strip' }))[0].status, 'fail');
  assert.equal((await runFiles(['parameter.test.ts'], { cwd: root, typeMode: 'transform' }))[0].status, 'pass');
});


test('only explicitly scheduled long files receive a bounded timeout override; no cases are skipped or retried',async t=>{
 const root=mkdtempSync(join(tmpdir(),'application-ci-file-timeouts-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const content="import {test} from 'node:test'; test('slow',async()=>{await new Promise(resolve=>setTimeout(resolve,900));});";
 writeFileSync(join(root,'ordinary.test.mjs'),content);writeFileSync(join(root,'selected.test.mjs'),content);
 const files=['ordinary.test.mjs','selected.test.mjs'];const results=await runFiles(files,{cwd:root,concurrency:1,timeoutMs:500,fileTimeouts:{'selected.test.mjs':2500}});
 assert.deepEqual(results.map(({file,status,timedOut})=>({file,status,timedOut})),[{file:files[0],status:'fail',timedOut:true},{file:files[1],status:'pass',timedOut:false}]);assert.equal(results[1].counts.passed,1);
 await assert.rejects(runFiles(files,{cwd:root,fileTimeouts:{'not-selected.test.mjs':2500}}),/Invalid per-file/);
});

test('the server, storage and qualification JavaScript suite includes joined behavior independent of typed tests',()=>{
  const files=serviceFiles(fileURLToPath(new URL('../',import.meta.url)));
  const pins=readFileSync(new URL('../.github/application-js-files.txt',import.meta.url),'utf8').trim().split(/\r?\n/);
  assert.deepEqual(verifySelection(pins,files),files);
  for(const path of ['scripts/turn-pressure.test.mjs','scripts/qualify-unified-desktop.test.mjs',
   'apps/server/test/desktop-audience-http.test.mjs','apps/server/test/inference-currentness-diagnostic.test.mjs',
   'apps/server/test/voice-preview-build.test.mjs','packages/storage-sqlite/test/visual-appearance.test.mjs'])
    assert.ok(files.includes(path),path);
  assert.ok(files.every(path=>!path.includes('node_modules/')&&path.endsWith('.test.mjs')));
  assert.throws(()=>verifySelection(pins,files.slice(1)),/manifest mismatch/);
});
