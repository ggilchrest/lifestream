import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {workspaceBrowser} from './fixtures/workspace-browser.mjs';
import {loadMigrations,loadConversationDeliveryMigrations} from '../../../packages/storage-sqlite/src/migrations/index.ts';
import {requireCompatibleReader} from '../../../scripts/qualify-unified-desktop.mjs';

const options={skip:!process.env.PLAYWRIGHT_MODULE,timeout:110000};
const saving='/api/runtime/v1/conversation-retention?scope=account';
const route='/api/runtime/v1/conversations';
const core=loadMigrations(),migrations=loadConversationDeliveryMigrations(core);
const savingSchemas=['1.0.0','1.1.0'];
test('carry a populated older installation through the delivery migration and route rollback, preserving newer decisions',options,async t=>{
 const f=await workspaceBrowser(t),{page,assistantId,principalId}=f;
 await f.enter();
 const saved=page.locator('#room-saved-timeline');
 const ask=async question=>{
  await page.locator('#room-message:enabled').fill(question);
  await page.locator('#room-send:enabled').click();
  await saved.getByText('Fixture response: '+question,{exact:true}).waitFor();
 };
 await ask('Original notes');
 let initial;
 const profile=await f.post('/api/auth/v1/accounts');
 assert.ok(profile.accounts.find(a=>a.principalId===principalId).assistantIds.includes(assistantId));
 await page.goto('about:blank');
 await f.restart({enableDelivery:true,whileStopped:paths=>{
  initial=requireCompatibleReader({...paths,migrations:core,savingSchemas});
  assert.equal(initial.delivery,false);
  assert.equal(initial.savingSchema,'1.0.0');
 }});
 await f.enter();
 await saved.getByText('Fixture response: Original notes',{exact:true}).waitFor();
 await ask('Written after upgrade');
 const {producerPin,conversationId}=await page.evaluate(async()=>({
  producerPin:(await import('/daily/owners/unified-desktop-contracts.js')).unifiedDesktopConsumerPins['conversation-history'],
  conversationId:window.lifestreamShell.history.readSelection().conversationId,
 }));
 const entries=async()=> (await f.post(route,{producerPin,request:{operation:'page',operationId:randomUUID(),
  payload:{conversationId,direction:'older'},schemaVersion:'1.0.0'}})).result.entries;
 const prior=await entries();
 assert.equal(prior.length,4);
 assert.equal((await f.post(route+'/erase',{producerPin,conversationId,entryId:prior[0].entryId,
  expectedRevision:prior[0].revision,operationId:randomUUID(),idempotencyKey:randomUUID()})).result.status,'completed');
 const draft=await f.post('/api/admin/v1/assistants/'+assistantId+'/revisions',
  {expectedRevision:1,displayName:'Reviewed later'});
 assert.equal(draft.profile.status,'draft');
 await f.post('/api/auth/v1/permissions',{principalId,assistantId,access:'none'});
 await page.locator('#open-settings').click();
 await page.locator('#settings-theme select').selectOption('dark');
 const toggle=page.locator('#settings-saving input:enabled');
 assert.equal(await toggle.isChecked(),true);
 const changed=page.waitForResponse(r=>r.url().endsWith(saving)&&r.request().method()==='POST');
 await toggle.click();assert.equal((await changed).status(),200);
 await toggle.waitFor();
 assert.equal(await toggle.isChecked(),false);
 await page.keyboard.press('Escape');
 const choice=await f.post(saving);
 assert.equal(choice.enabled,false);
 const expected=await entries();
 assert.equal(expected[0].content.state,'redacted');
 assert.equal(expected[3].content.text,'Fixture response: Written after upgrade');
 const after=await f.post('/api/auth/v1/accounts');
 const revoked=after.accounts.find(a=>a.principalId===principalId);
 assert.deepEqual(revoked.assistantIds,[]);
 const policyPath=join(f.root,'auth','conversation-retention-policy','owner.json');
 const bytes=await readFile(policyPath),metadata=await stat(policyPath);
 await page.goto('about:blank');
 await f.restart({whileStopped:paths=>{
  assert.throws(()=>requireCompatibleReader({...paths,migrations:core,savingSchemas}),/incompatible_migration_inventory/);
  assert.throws(()=>requireCompatibleReader({...paths,migrations,savingSchemas:['1.0.0']}),/incompatible_saving_reader/);
  const current=requireCompatibleReader({...paths,migrations,savingSchemas});
  assert.deepEqual(current,{migrationCount:initial.migrationCount+1,savingSchema:'1.1.0',delivery:true});
 }});
 // Roll just the entrypoint back to Control. Retain the exact compatible
 // backend. Returning to Daily must not restore pre-migration state.
 await page.goto(f.origin+'/control/#account');
 await page.waitForFunction(()=>window.lifestreamAuth?.session);
 await f.enter();
 await saved.getByText('Content redacted.',{exact:true}).waitFor();
 assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
 assert.deepEqual(await entries(),expected);
 const restored=await f.post(saving);
 assert.equal(restored.enabled,false);assert.equal(restored.revision,choice.revision);
 const accounts=await f.post('/api/auth/v1/accounts');
 assert.deepEqual(accounts.accounts.find(a=>a.principalId===principalId),revoked);
 const details=await f.post('/api/admin/v1/assistants/'+assistantId);
 assert.equal(details.profiles.find(p=>p.profileId===draft.profile.profileId).status,'draft');
 assert.deepEqual(await readFile(policyPath),bytes);
 const next=await stat(policyPath);
 for(const field of ['uid','gid','mode'])assert.equal(next[field],metadata[field]);
 assert.deepEqual(f.errors,[]);
});
