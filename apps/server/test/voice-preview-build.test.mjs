import assert from 'node:assert/strict';
import test from 'node:test';
import {access, cp, mkdtemp, mkdir, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {withVoiceProbe} from './fixtures/native-voice-preview.mjs';

test('SwiftPM sees a new core source and cleans failed and successful preview builds', {
  skip: process.platform !== 'darwin' && 'Native Swift module requires a macOS host'
}, async t => {
  const tmp = await mkdtemp(join(tmpdir(), 'ls-voice-build-test-'));
  t.after(() => rm(tmp, {recursive: true, force: true}));
  const ios = fileURLToPath(new URL('../../ios/', import.meta.url));
  const core = join(tmp, 'core');
  const scratch = join(tmp, 'scratch');
  await mkdir(scratch);
  for (const part of ['Package.swift', 'Sources', 'Tests']) {
    await cp(join(ios, 'native', part), join(core, part), {recursive: true});
  }
  const sentinel = join(core, 'Sources/AssistantCore/NewPackageMember.swift');
  await writeFile(sentinel, '#error("deliberate package discovery failure")\n');
  await assert.rejects(withVoiceProbe(() => assert.fail('unexpected executable'), {core, scratch}),
    /deliberate package discovery failure/);
  assert.deepEqual(await readdir(scratch), []);
  await writeFile(sentinel, 'struct NewPackageMember {}\n');
  await withVoiceProbe(binary => access(binary), {core, scratch});
  assert.deepEqual(await readdir(scratch), []);
});
