// Historical captures are data. Only a probe shipped with this test
// suite can become executable. Preserve its original assertions and use
// the full package with its generated resource accessor.
import {strict as assert} from 'node:assert';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {assistantCoreArguments} from '../../scripts/assistant-core-build.mjs';

const probes=new Set([
 'mobile-control-captured-host.swift','mobile-control-host-fixture.swift','mobile-control-original-probe.swift',
 'mobile-control-final-regenerate.swift','mobile-control-final-replay.swift',
 'mobile-health-joined-generate.swift','mobile-health-joined-replay.swift',
]);

export async function buildRetainedProbe(directory,name){
 assert.ok(probes.has(name),'Expected a checked-in mobile replay probe');
 const body=await readFile(new URL('../'+name,import.meta.url),'utf8');
 const main=join(directory,'main.swift'),out=join(directory,'probe');
 await writeFile(main,'@testable import AssistantCore\n'+body,{mode:0o600});
 execFileSync('swiftc',[...assistantCoreArguments(),main,'-o',out],{stdio:['ignore','pipe','pipe']});
 return out;
}
