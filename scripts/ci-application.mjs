import { execFileSync } from 'node:child_process';
import { runFiles } from './ci-application-runner.mjs';
import { globSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
// Daily, Control, mobile and packaged desktop have their own suites.
// Keep historical activity-only tests available on their original paths.
const archivedActivities=new Set([
  'apps/server/test/ct-first-cause-diagnostics.test.mjs',
  'apps/server/test/host-cause-retention.test.mjs',
  'apps/server/test/host-custody-refresh.test.mjs',
  'apps/server/test/initial-custody-admission.test.mjs',
  'apps/server/test/pending-cancellation-origin.test.mjs',
  'apps/server/test/retired-host-cancellation.test.mjs',
  'apps/server/test/terminal-supervisor-catch.test.mjs',
  'scripts/build-server-compiled.test.mjs',
  'scripts/qualify-local-game-performance.test.mjs',
  'scripts/qualify-local-game.test.mjs',
  'scripts/supervised-game-runtime.test.mjs',
]);
export function serviceFiles(directory){
  const candidates=['apps/server/test/*.test.mjs','packages/storage-sqlite/test/*.test.mjs','scripts/*.test.mjs'];
  return candidates.flatMap(pattern=>globSync(pattern,{cwd:directory}))
    .map(file=>file.replaceAll('\\','/')).filter(file=>!archivedActivities.has(file)).sort();
}
export const patterns = ['tests/**/*.test.ts', 'packages/**/*.test.ts', 'apps/**/*.test.ts'];
const digest = (s) => createHash('sha256').update(s).digest('hex');
// Only the measured expanded Health fixture has a larger bounded file budget.
export const applicationFileTimeouts=Object.freeze({'apps/server/test/health-sharing-network.test.ts':900_000});

export function verifySelection(expected, actual) {
  const files = [...new Set(actual)].sort();
  if (!expected.length || !files.length || actual.length !== files.length || expected.length !== new Set(expected).size ||
      JSON.stringify([...expected].sort()) !== JSON.stringify(files)) {
    throw new Error(`Application test manifest mismatch: missing=${expected.filter(f => !files.includes(f)).join(',')} extra=${files.filter(f => !expected.includes(f)).join(',')}`);
  }
  return files;
}

// Shadow only: no job is skipped using this output. Unknown paths, missing
// history and non-modification statuses deliberately require the full lane.
export function classify(diff) {
  if (!diff || !diff.length || diff.at(-1) !== '\0') return 'full';
  const fields = diff.slice(0, -1).split('\0');
  if (fields.length % 2 !== 0) return 'full';
  for (let i = 0; i < fields.length; i += 2) {
    if (fields[i] !== 'M' || fields[i + 1] !== 'README.md') return 'full';
  }
  return 'docs-candidate';
}

export function verifyBuildAssets(directory) {
  const manifest = [];
  for (const [source, destination, suffix] of [
    ['apps/server/src/config/profiles', 'apps/server/dist/config/profiles', '.json'],
    ['packages/storage-sqlite/src/migrations', 'packages/storage-sqlite/dist/migrations', '.sql'],
    ['packages/contracts/src/schemas', 'packages/contracts/dist/schemas', '.json'],
  ]) {
    const names = verifySelection(readdirSync(join(directory, source)).filter(f => f.endsWith(suffix)),
      readdirSync(join(directory, destination)).filter(f => f.endsWith(suffix)));
    for (const name of names) {
      const published = join(destination, name);
      const bytes = readFileSync(join(directory, published));
      if (!bytes.equals(readFileSync(join(directory, source, name)))) throw new Error(`Build asset differs: ${published}`);
      manifest.push([published.replaceAll('\\', '/'), digest(bytes)]);
    }
  }
  for (const path of ['apps/control-web/vad-bundle.js', 'apps/server/dist/index.js']) {
    const bytes = readFileSync(join(directory, path));
    if (!bytes.length) throw new Error(`Empty build output: ${path}`);
    manifest.push([path, digest(bytes)]);
  }
  return manifest;
}

// Cache only pnpm's dependency store. Compilation always runs from source, so
// source/target/feature changes never retrieve stale compiled or native output.
export function dependencyCacheKey(directory, { platform, arch, node, pnpm }) {
  const pin = readFileSync(join(directory, '.node-version'), 'utf8').trim();
  if (node !== pin || pnpm !== '10.0.0') throw new Error('CI toolchain differs from repository pins');
  const manifests = ['.node-version', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'package.json',
    ...globSync(['apps/**/package.json', 'packages/**/package.json'], {
      cwd: directory, exclude: ['**/node_modules/**', '**/dist/**', '**/.private/**'],
    }).map(path => path.replaceAll('\\', '/'))].sort();
  const inputs = manifests.map(path => [path, digest(readFileSync(join(directory, path)))]);
  return `application-pnpm-${platform}-${arch}-node-${node}-pnpm-${pnpm}-${digest(JSON.stringify(inputs))}`;
}

async function main() {
  const [mode, base] = process.argv.slice(2);
  if (mode === 'cache-key') {
    console.log(dependencyCacheKey(root, { platform: process.platform, arch: process.arch, node: process.versions.node, pnpm: base }));
    return;
  }
  if (mode === 'verify-assets') {
    const manifest = verifyBuildAssets(root);
    console.log(JSON.stringify({ assets: manifest.length, sha256: digest(JSON.stringify(manifest)), manifest }));
    return;
  }
  if (mode === 'shadow') {
    let diff;
    try {
      if (!base) throw new Error('No supplied base');
      const mergeBase = execFileSync('git', ['merge-base', base, 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
      diff = execFileSync('git', ['diff', '--name-status', '-z', '-M', mergeBase, 'HEAD'], { cwd: root, encoding: 'utf8' });
    } catch { /* no usable base: full */ }
    console.log(JSON.stringify({ proposed: classify(diff), executed: 'full' }));
    return;
  }
  if (mode !== 'verify' && mode !== 'test' && mode !== 'test-js') throw new Error('Expected verify, verify-assets, cache-key, test, test-js or shadow');
  const serviceOrder=readFileSync(new URL('../.github/application-js-files.txt',import.meta.url),'utf8').trim().split(/\r?\n/).filter(Boolean);
  const js=verifySelection(serviceOrder,serviceFiles(root));
  const expected = readFileSync(new URL('../.github/application-ts-files.txt', import.meta.url), 'utf8').trim().split(/\r?\n/).filter(Boolean);
  const files = verifySelection(expected, patterns.flatMap(pattern => globSync(pattern, { cwd: root })).map(f => f.replaceAll('\\', '/')));
  console.log(JSON.stringify({ jsFiles:js.length, jsSha256:digest(js.join('\n')+'\n'), files: files.length, sha256: digest(files.join('\n') + '\n'), scheduleSha256: digest(expected.join('\n') + '\n') }));
  if (mode === 'test'||mode === 'test-js') {
    // The fixed roster order is a measured scheduling hint, never a coverage filter.
    const results = mode==='test-js' ? await runFiles(serviceOrder,{cwd:root,concurrency:2})
      : await runFiles(expected, { cwd: root, fileTimeouts:applicationFileTimeouts });
    const manifest = [...results].sort((a,b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0).map(({ file, status, counts, cases }) => ({ file, status, counts, cases }));
    console.log(JSON.stringify({ files: results.length, failedFiles: results.filter(row => row.status !== 'pass').length,
      caseManifestSha256: digest(JSON.stringify(manifest)) }));
    if (process.env.CI_CASE_MANIFEST) writeFileSync(process.env.CI_CASE_MANIFEST, JSON.stringify({ manifest, results }, null, 2), { flag: 'wx' });
    process.exitCode = results.some(row => row.status !== 'pass') ? 1 : 0;
  }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
