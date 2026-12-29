import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('joined approval cases use a separate World process and never import the producer implementation',async()=>{
 for(const name of ['pwce-approval-gateway-fixture','check-pwce-action-refusal','check-pwce-host-approval','check-pwce-approval-recovery']){
  const source=await readFile(new URL('./'+name+'.mjs',import.meta.url),'utf8');
  assert.doesNotMatch(source,/\bload\(['"]src\/|PWCE\/src\/|\bf\.(?:actions|store|approvals|gateway)\./);
  if(name==='pwce-approval-gateway-fixture'){
   assert.match(source,/\bfork\(/);assert.match(source,/scripts\/approval-qualification-host\.mjs/);
  }
 }
});
