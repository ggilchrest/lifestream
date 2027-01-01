import {createHash} from 'node:crypto';
import {lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {isAbsolute, join} from 'node:path';
import type {TestContext} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';

// Independently recorded before the Health source-consent family was added.
// Only the journal and its one non-builtin runtime import participate.
const journalDigest = '1e661b00264c6f6862965ba5ab8c06825e1600515a0ce10746f2b3c463735cf1';
const presenceDigest = '135c7d0e080e43acbcc54afba40cef28c369b6a78db1a79329c75fdda4fc45ed';
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

export async function loadLegacyHealthReader(t: TestContext, selected: string) {
  const source = selected.startsWith('file:') ? fileURLToPath(selected) : selected;
  if (!isAbsolute(source)) throw Error('Supply an absolute local path for the Health journal');
  const file = lstatSync(source);
  if (!file.isFile() || file.size !== 27452) throw Error('Health journal source mismatch');
  const bytes = readFileSync(source);
  if (sha256(bytes) !== journalDigest) throw Error('Health journal source mismatch');

  // Never import a module directly from a supplied directory. Stage only
  // the checked bytes, resolving the recorded import against this checkout.
  const runtime = fileURLToPath(new URL('../../src/runtime/', import.meta.url));
  if (sha256(readFileSync(join(runtime, 'canonical-presence-owners.ts'))) !== presenceDigest) {
    throw Error('Health journal dependency mismatch');
  }
  const dir = mkdtempSync(join(tmpdir(), 'health-journal-reader-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  mkdirSync(join(dir, 'admin'), {mode: 0o700});
  symlinkSync(runtime, join(dir, 'runtime'), process.platform === 'win32' ? 'junction' : 'dir');
  const journal = join(dir, 'admin', 'recovery-journal.ts');
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}\n', {flag: 'wx', mode: 0o600});
  writeFileSync(journal, bytes, {flag: 'wx', mode: 0o400});
  return import(pathToFileURL(journal).href);
}
