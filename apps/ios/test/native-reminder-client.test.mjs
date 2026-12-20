import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';

test('native iPhone reminder coordinator replays only matching durable dispositions across synthetic sessions', {skip:process.platform!=='darwin'}, async () => {
  const dir = await mkdtemp(join(tmpdir(),'lifestream-reminder-'));
  const root = fileURLToPath(new URL('../',import.meta.url));
  try {
    execFileSync('xcrun',['swiftc','-emit-library','-emit-module','-module-name','AssistantCore',
      join(root,'native/Sources/AssistantCore/ReminderDelivery.swift'),join(root,'native/Sources/AssistantCore/PersonalSessionAccess.swift'),'-emit-module-path',join(dir,'AssistantCore.swiftmodule'),'-o',join(dir,'libAssistantCore.dylib')]);
    execFileSync('xcrun',['swiftc','-parse-as-library','-I',dir,'-L',dir,'-lAssistantCore','-Xlinker','-rpath','-Xlinker',dir,
      join(root,'ios/App/CapApp-SPM/Sources/CapApp-SPM/NativeReminderClient.swift'),join(root,'test/native-reminder-client-probe.swift'),'-o',join(dir,'probe')]);
    assert.match(execFileSync(join(dir,'probe'),{encoding:'utf8'}),/synthetic lifecycle passed/);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
