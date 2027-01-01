// Offline startup and registration regression only. A retained producer is
// data here. The separate original end-to-end test still requires its host.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {lstat, readFile, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {compileCurrentContext} from '../test/fixtures/matched-context.mjs';

// Recorded independently in the synthetic v4 provenance and the selected
// producer's case manifest. No identity, calendar contents or driver is shipped.
const snapshotDigest = '5096d0f08430a3dbfcec136e8dfe9f3c15bac8576b21b6f285fa4b2f70c48c88';
const captureDigest = 'dae3f0e5780fbde330273a8eba679e10c2ed1388a857fd62903759b073540b6f';

async function verified(path, expected, name) {
  const stat = await lstat(path);
  assert.ok(stat.isFile() && stat.size <= 100000, 'Expected a small regular file');
  const bytes = await readFile(path);
  assert.ok(createHash('sha256').update(bytes).digest('hex') === expected, name + ' mismatch');
  return bytes;
}

export async function readLaunchInputs(args) {
  assert.ok(args.length === 2, 'Supply two synthetic JSON files, the v4 snapshot and the approved capture');
  const snapshot = await verified(args[0], snapshotDigest, 'Calendar snapshot');
  const capture = await verified(args[1], captureDigest, 'Calendar capture');
  return {snapshot, capture};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const {snapshot, capture} = await readLaunchInputs(process.argv.slice(2));
  assert.equal(process.platform, 'darwin', 'The original Calendar probe requires macOS Foundation');
  for (const disabled of [false, true]) {
    test(disabled ? 'Recovery build leaves Calendar inactive' : 'Normal launch keeps the original binding and refuses reentry',
      {timeout: 400000}, async t => {
        const {work, binary} = await compileCurrentContext(t, 'native-calendar-launch', {disabled});
        const seed = join(work, 'v4.json');
        const options = {mode: 0o400, flag: 'wx'};
        await writeFile(seed, snapshot, options);
        await writeFile(join(work, 'explicitApprovedSynthetic.json'), capture, options);
        // Only these two entry points run locally. Never forward command-line
        // arguments to the probe, which also has a separate joined mode.
        function run(reentry) {
          const result = spawnSync(binary, reentry ? ['reentry'] : [], {
            cwd: work, encoding: 'utf8', timeout: 20000, killSignal: 'SIGKILL',
            env: {HOME: work, TMPDIR: tmpdir(), NATIVE_RECOVERY_V4: seed, CALENDAR_SELECTED_PRODUCER: work}
          });
          if (result.error) throw result.error;
          assert.equal(result.status, 0, 'Calendar launch probe failed');
          assert.match(result.stdout, reentry ? /registration reentry causal fixture passed/ : /recovery inactivity passed/);
        }
        run(false);
        if (!disabled) run(true);
        assert.deepEqual(await readFile(seed), snapshot);
        assert.deepEqual(await readFile(join(work, 'explicitApprovedSynthetic.json')), capture);
      });
  }
}
