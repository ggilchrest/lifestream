import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {readLaunchInputs} from '../scripts/verify-calendar-launch.mjs';

test('offline Calendar replay refuses missing, extra and unverified launch inputs before compilation', async t => {
  const root = await mkdtemp(join(tmpdir(), 'calendar-refusal-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const snapshot = join(root, 'v4.json');
  const capture = join(root, 'explicitApprovedSynthetic.json');
  await writeFile(snapshot, '{"version":4}');
  await writeFile(capture, '{"captured":[]}');
  for (const args of [[], [snapshot], [snapshot, capture, 'positive']]) {
    await assert.rejects(readLaunchInputs(args), /two synthetic JSON files/);
  }
  await assert.rejects(readLaunchInputs([root, capture]), /regular file/);
  await assert.rejects(readLaunchInputs([snapshot, capture]), /snapshot mismatch/);
  // Matching the expected length alone is insufficient.
  await writeFile(snapshot, Buffer.alloc(1756));
  await assert.rejects(readLaunchInputs([snapshot, capture]), /snapshot mismatch/);
});
