import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {loadLegacyHealthReader} from './fixtures/legacy-health-reader.ts';

test('an unrelated or newer journal cannot substitute for the independently pinned reader', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'health-reader-refusal-'));
  t.after(() => rmSync(folder, {recursive: true, force: true}));
  const file = join(folder, 'recovery-journal.ts');
  const source = readFileSync(new URL('../src/admin/recovery-journal.ts', import.meta.url));
  for (const input of [source, source.subarray(0, 27452), Buffer.from('throw Error("should not run")')]) {
    writeFileSync(file, input);
    await assert.rejects(loadLegacyHealthReader(t, file), /Health journal source mismatch/);
    assert.deepEqual(readFileSync(file), input);
  }
  await assert.rejects(loadLegacyHealthReader(t, pathToFileURL(file).href), /Health journal source mismatch/);
});

test('the reader accepts only an explicit local file', async t => {
  for (const path of ['', '.', './reader.ts', 'https://example.invalid/reader.ts', 'node:fs']) {
    await assert.rejects(loadLegacyHealthReader(t, path), /absolute local/);
  }
});
