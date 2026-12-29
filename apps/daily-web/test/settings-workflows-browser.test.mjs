import {test} from 'node:test';
import assert from 'node:assert/strict';
import {workspaceBrowser} from './fixtures/workspace-browser.mjs';
const options={skip:!process.env.PLAYWRIGHT_MODULE,timeout:55000};

async function go(f,name){
 await f.page.goto(f.origin+'/daily/?settings='+name);
 const panel=f.page.locator('#workspace-dialog[open] [data-destination="'+name+'"]');
 try{await panel.locator('.workflow-content:not([inert])').waitFor();}
 catch(error){throw Error('Failed to open '+name+' · '+f.errors.join(' · ')+' · '+
  await f.page.locator('#settings-tab-status').textContent(),{cause:error});}
 return panel;
}
test('unsaved edits cancel dismissal and a reviewed personal choice persists until revoked',options,async t=>{
 const f=await workspaceBrowser(t),{page}=f;
 await f.enter();
 const panel=await go(f,'person'),value='Ordinary test preference';
 await panel.locator('#person-key').fill('test.preference');
 await panel.locator('#person-value').fill(value);
 await page.locator('#close-dialog').click();
 await page.getByRole('button',{name:'Keep editing'}).click();
 assert.equal(await panel.locator('#person-value').inputValue(),value);
 await panel.locator('#person-add').click();
 await panel.locator('#person-keys').selectOption('test.preference');
 await panel.locator('#person-scope').click();
 await panel.locator('#person-preview').click();
 await panel.locator('#person-activate:enabled').waitFor();
 const before=await f.post('/api/admin/v1/people/me');
 assert.equal(before.profiles.filter(v=>v.status==='active').length,0);
 await panel.locator('#person-activate').click();
 await panel.getByText('Profile saved.',{exact:true}).waitFor();
 const next=await go(f,'person');
 assert.match(await next.locator('#person-declarations').innerText(),/Ordinary test preference/);
 const active=(await f.post('/api/admin/v1/people/me')).profiles.find(p=>p.status==='active');
 assert.deepEqual(active.assistantScopes[0].allowedKeys,['test.preference']);
 await next.locator('#person-revoke').click();
 await next.getByText(/Active profile revoked/).waitFor();
 assert.equal((await f.post('/api/admin/v1/people/me')).profiles.filter(v=>v.status==='active').length,0);
 assert.deepEqual(f.errors,[]);
});
test('lost change acknowledgment is resolved from the original operation, with no second write',options,async t=>{
 const f=await workspaceBrowser(t),{page}=f;
 await f.enter();
 const panel=await go(f,'person');
 await panel.locator('#person-key').fill('fixture');
 await panel.locator('#person-value').fill('Observe no duplicates');
 await panel.locator('#person-add').click();
 let writes=0,readId=null,operation=null;
 page.on('request',req=>{if(req.url().includes('settings-operations/'))readId=req.url().split('/').pop();});
 await page.route('**/api/admin/v1/people/me',async route=>{
  if(route.request().method()!=='POST')return route.continue();
  writes++;operation=route.request().headers()['x-lifestream-settings-operation'];
  const result=await route.fetch();assert.equal(result.status(),201);
  await route.abort('failed');
 });
 await panel.locator('#person-preview').click();
 await panel.getByRole('button',{name:'Check operation'}).click();
 await panel.getByText(/Change recorded/).waitFor();
 assert.equal(writes,1);assert.ok(operation);assert.equal(readId,operation);
 assert.equal((await f.post('/api/admin/v1/people/me')).profiles.length,1);
 assert.deepEqual(f.errors,[]);
});
test('a draft for learning topics and a rollback cannot silently become the active profile',options,async t=>{
 const f=await workspaceBrowser(t),{page}=f;
 await f.enter();
 const panel=await go(f,'profile');
 const profiles=async()=> (await f.post('/api/admin/v1/assistants/'+f.assistantId)).profiles;
 await panel.getByText('Learning topics and revision history').click();
 const topic=panel.locator('[data-learning-topic=attentionMusic]');
 await topic.check();
 await panel.getByText('Preview learning changes').click();
 const save=panel.getByText('Save inactive learning draft');
 await save.waitFor();
 assert.equal((await profiles()).length,1);
 await save.click();
 await panel.getByText('Activate reviewed revision').waitFor();
 assert.equal((await profiles()).find(x=>x.status==='active').revision,1);
 await panel.getByText('Activate reviewed revision').click();
 await page.locator('#workspace-dialog').waitFor({state:'hidden'});
 const revisions=await profiles();
 assert.equal(revisions.find(x=>x.status==='active').adaptivePersonaPolicy.dimensions[0].key,'attentionMusic');
 const again=await go(f,'profile');
 await again.getByText('Learning topics and revision history').click();
 await again.getByText('Prepare rollback draft').click();
 await again.getByText('Activate reviewed revision').waitFor();
 const last=await profiles();
 assert.equal(last.find(x=>x.status==='active').revision,2);
 assert.equal(last.find(x=>x.revision===3).status,'draft');
 assert.deepEqual(f.errors,[]);
});
test('an ordinary Use-only member cannot open installation users or read the owner profile',options,async t=>{
 const f=await workspaceBrowser(t),member=await f.open();
 await f.enter(member,f.member);
 const reads=[];member.on('request',req=>{if(req.url().endsWith('/api/auth/v1/accounts'))reads.push(req.method());});
 await member.goto(f.origin+'/daily/?settings=people');
 await f.ready(member);
 await member.locator('#settings-tab-status:not([hidden])').waitFor();
 assert.equal(await member.locator('#security-account-list').count(),0);
 assert.equal(await member.locator('[data-settings-family="family-30"]').count(),0);
 assert.doesNotMatch(await member.locator('body').innerText(),/fixture-owner/);
 assert.deepEqual(reads,[]);
 await member.goto(f.origin+'/daily/?settings=person');
 await member.locator('#person-key').waitFor();
 assert.doesNotMatch(await member.locator('#dialog-content').innerText(),/fixture-owner/);
});

test('independent sessions retain the winning settings draft, require review and reload after a conflict',options,async t=>{
 const f=await workspaceBrowser(t),other=await f.open();
 await f.enter();await f.enter(other,f.credentials);
 const winner=await go(f,'profile'),loser=await go({...f,page:other},'profile');
 for(const [panel,choice] of [[winner,'Reading'],[loser,'Astronomy']]){
  await panel.getByText('Learning topics and revision history').click();
  await panel.locator('[data-learning-topic=attention'+choice+']').check();
  await panel.getByText('Preview learning changes').click();
  await panel.getByText('Save inactive learning draft').waitFor();
 }
 await winner.getByText('Save inactive learning draft').click();
 await winner.getByText('Activate reviewed revision').waitFor();
 await loser.getByText('Save inactive learning draft').click();
 await loser.locator('.workflow-status').filter({hasText:/saved version changed/}).waitFor();
 assert.equal(await loser.locator('.workflow-content').evaluate(content=>content.inert),true);
 await loser.getByText('Reload current values').click();
 await other.getByRole('button',{name:'Discard edits'}).click();
 await loser.getByText('Learning topics and revision history').click();
 await loser.getByText('Review draft').click();
 await loser.getByText('attentionReading',{exact:true}).waitFor();
 assert.equal(await loser.getByText('attentionAstronomy',{exact:true}).count(),0);
 await winner.getByText('Activate reviewed revision').click();
 await f.page.locator('#workspace-dialog').waitFor({state:'hidden'});
 await other.reload();await f.ready(other);
 const details=await f.post('/api/admin/v1/assistants/'+f.assistantId,undefined,other);
 assert.equal(details.profiles.length,2);
 const active=details.profiles.find(p=>p.status==='active');
 assert.equal(active.revision,2);
 assert.deepEqual(active.adaptivePersonaPolicy.dimensions.map(d=>d.key),['attentionReading']);
 assert.deepEqual(f.errors,[]);
});
