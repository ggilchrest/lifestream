import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceBrowser} from './fixtures/workspace-browser.mjs';

const opt={timeout:90000,skip:!process.env.PLAYWRIGHT_MODULE};
async function send(page,text){
 await page.locator('#room-message:enabled').fill(text);
 await page.locator('#room-send:enabled').click();
 await page.getByText('Fixture response: '+text,{exact:true}).filter({visible:true}).first().waitFor();
}
async function choose(page,username){
 await page.locator('#open-account').click();
 const accounts=page.locator('#workspace-accounts');
 await accounts.getByText('Switch user',{exact:true}).click();
 await accounts.getByRole('button',{name:'Search users'}).click();
 await accounts.getByRole('button',{name:'Work privately as '+username,exact:true}).click();
}
async function waitForOwner(page,username){
 await page.waitForFunction(name=>window.lifestreamUserContext?.readScopeState().phase==='ready'&&
  !window.lifestreamUserContext.readScopeState().busy&&window.lifestreamUserContext.read()?.effectiveUser.username===name&&
  document.documentElement.dataset.audienceProtected==='false'&&!document.querySelector('#room-message').disabled,
  username,{timeout:14000});
}
const observe=async page=>page.evaluate(()=>({state:window.lifestreamUserContext?.readScopeState(),
 current:window.lifestreamUserContext?.read()?.effectiveUser.username,banner:document.querySelector('#acting-label').innerText,
 privacy:document.documentElement.dataset.audienceProtected,status:document.querySelector('#room-status').innerText,
 account:document.querySelector('#native-account-dialog').open,selected:!!window.lifestreamShell?.history?.readSelection(),
 pending:window.lifestreamUserContext?.snapshot().status}));
test('two tabs bind the same effective user, the other sign-in remains separate and Return restores the exact chat',opt,async t=>{
 const f=await workspaceBrowser(t,{server:{conversationDeliverySchemaPlan:'conversation-delivery/1'}}),{page}=f;
 await f.enter();await send(page,'Owner original');
 await page.locator('#room-saved-timeline').getByText('Owner original',{exact:true}).waitFor();
 const before=await page.evaluate(()=>window.lifestreamShell.history.readSelection().conversationId);
 const sibling=await page.context().newPage();
 await sibling.route('**/*',r=>r.request().url().startsWith(f.origin+'/')?r.continue():r.abort());
 await f.enter(sibling);
 await sibling.locator('#room-saved-timeline').getByText('Owner original',{exact:true}).waitFor();
 await sibling.locator('#room-message').fill('Unsent in sibling');
 const separate=await f.open();await f.enter(separate,f.credentials);
 await separate.locator('#room-message').fill('An independent draft');
 const attempts=[];
 page.on('request',r=>{if(r.url().endsWith('/user-context/switch'))attempts.push(r.postDataJSON());});
 try{
  await choose(page,f.member.username);
  await Promise.all([page,sibling].map(p=>waitForOwner(p,f.member.username)));
  assert.equal(attempts.length,1);
  for(const p of [page,sibling]){
   assert.ok(await p.locator('#return-account').isVisible());
   assert.match(await p.locator('#acting-label').innerText(),/fixture-owner.*Acting as fixture-member/);
   assert.equal(await p.locator('#room-message').inputValue(),'');
   assert.doesNotMatch(await p.locator('#conversation').innerText(),/Owner original|Unsent in sibling/);
  }
  assert.equal((await observe(separate)).current,f.credentials.username);
  assert.equal(await separate.locator('#room-message').inputValue(),'An independent draft');
  await send(page,'My administrative reply');
  assert.match(await page.locator('#conversation').innerText(),/Sent by administrator fixture-owner for fixture-member/);
  await page.setViewportSize({width:375,height:722});
  assert.ok(await page.locator('#return-account').isVisible());
  await page.locator('#return-account').click();
  await Promise.all([page,sibling].map(p=>waitForOwner(p,f.credentials.username)));
  for(const p of [page,sibling]){
   await p.locator('#room-saved-timeline').getByText('Owner original',{exact:true}).waitFor();
   assert.equal(await p.evaluate(()=>window.lifestreamShell.history.readSelection().conversationId),before);
   assert.doesNotMatch(await p.locator('#conversation').innerText(),/My administrative reply/);
  }
  assert.deepEqual(f.errors,[]);
 }catch(error){
  t.diagnostic(JSON.stringify({attempts:attempts.length,errors:f.errors,views:await Promise.all([page,sibling,separate].map(observe))}));
  throw error;
 }
});
test('role grant requires an exact human review and survives a fresh sign-in',opt,async t=>{
 const f=await workspaceBrowser(t),{page}=f;
 await f.enter();
 await page.goto(f.origin+'/daily/?settings=people');
 const panel=page.locator('#workspace-dialog [data-destination=people]');
 await panel.getByText('System administrators',{exact:true}).click();
 const grant=panel.getByRole('button',{name:'Grant administrator for '+f.member.username});
 await grant.click();await panel.getByRole('button',{name:'Cancel role change'}).click();
 const role=()=>page.evaluate(async()=>window.lifestreamAuth.request('/api/auth/v1/user-context/roles',undefined,false,{
  headers:{'x-lifestream-user-context':window.lifestreamUserContext.read().contextRef}}));
 assert.ok(!(await role()).members.includes(f.principalId));
 await grant.click();
 const result=page.waitForResponse(r=>r.url().endsWith('/user-context/roles')&&r.request().method()==='POST');
 await panel.getByRole('button',{name:'Confirm role change'}).click();
 const response=await result;assert.equal(response.status(),200);
 const other=await f.open();await f.enter(other,f.member);
 const state=await other.evaluate(()=>window.lifestreamUserContext.read().actor);
 assert.equal(state.owner,false);assert.equal(state.systemAdministrator,true);
 await other.locator('#open-account').click();await other.getByText('Switch user',{exact:true}).waitFor();
 assert.deepEqual(f.errors,[]);
});

for(const kind of ['button','message'])test('a shared screen protects an acting workspace via '+kind+' and still offers a redacted return',opt,async t=>{
 const f=await workspaceBrowser(t),{page}=f;
 await f.enter();await choose(page,f.member.username);await waitForOwner(page,f.member.username);
 await send(page,'Synthetic private content');
 const ref=await page.evaluate(()=>window.lifestreamUserContext.read().contextRef);
 const denied=await page.evaluate(async()=>{
  const post=(path,data)=>window.lifestreamAuth.request(path,data,true,{headers:{'x-lifestream-user-context':window.lifestreamUserContext.read().contextRef}});
  const attempts=['open','start','resume'].map(operation=>post('/api/runtime/v1/audience/desktop',{operation,browser:{}}));
  attempts.push(post('/api/runtime/v1/messages',{userInput:'Unscoped request'}));
  return Promise.all(attempts.map(p=>p.then(()=>200,e=>e.status)));
 });
 assert.deepEqual(denied,[403,403,403,403]);
 // The disclosure change can cancel the SSE fetch before its headers arrive.
 const outcome=page.waitForRequest(r=>r.url().endsWith(kind==='button'?'/audience/desktop':'/messages')&&r.method()==='POST');
 if(kind==='button'){await page.locator('#presence').click();await page.locator('[data-audience-shared]').click();}
 else{
  await page.locator('#room-message').fill('We have company.');
  await page.locator('#room-send').click();
 }
 assert.equal((await outcome).headers()['x-lifestream-user-context'],ref);
 await page.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='true'&&
  document.querySelector('#acting-context').hasAttribute('data-covered'));
 assert.equal(await page.evaluate(()=>window.lifestreamUserContext.read().contextRef),ref);
 assert.ok(await page.locator('#return-account').isVisible());
 assert.ok(await page.locator('[data-audience-unlock]').isHidden());
 assert.doesNotMatch(await page.locator('body').innerText(),/Synthetic private content|fixture-member|fixture-owner/);
 const snapshot=await f.post('/api/runtime/v1/audience');
 assert.equal(snapshot.privateAllowed,false);assert.equal(snapshot.classification,'shared');
 await page.locator('#return-account').click();
 await page.waitForFunction(()=>window.lifestreamUserContext.read()?.impersonating===false);
 assert.equal(await page.evaluate(()=>document.documentElement.dataset.audienceProtected),'true');
 if(!await page.locator('#session-menu').evaluate(node=>node.open))await page.locator('#presence').click();
 await page.locator('[data-audience-unlock]:enabled').click();
 await waitForOwner(page,f.credentials.username);
 assert.doesNotMatch(await page.locator('body').innerText(),/Synthetic private content/);
 assert.deepEqual(f.errors,[]);
});

test('a switch in another tab retires an in-flight profile review without writing it to either account',opt,async t=>{
 const f=await workspaceBrowser(t),{page}=f;
 await f.enter();await choose(page,f.member.username);await waitForOwner(page,f.member.username);
 const sibling=await page.context().newPage();
 await sibling.route('**/*',r=>r.request().url().startsWith(f.origin+'/')?r.continue():r.abort());
 await f.enter(sibling);await waitForOwner(sibling,f.member.username);
 await page.locator('#open-settings').click();
 await page.locator('#settings-advanced summary').first().click();
 await page.locator('button[data-settings-destination="person"]').click();
 const panel=page.locator('[data-destination="person"]');
 await panel.locator('#person-key').fill('test.preference');
 await panel.locator('#person-value').fill('Separate review text');
 await panel.locator('#person-add').click();
 const ready=Promise.withResolvers(),resume=Promise.withResolvers(),outcome=Promise.withResolvers();
 await page.route('**/api/admin/v1/people/me',async route=>{
  if(route.request().method()!=='POST')return route.continue();
  ready.resolve();
  await resume.promise;
  try{
   const value=await route.fetch();
   outcome.resolve(value.status());await route.fulfill({response:value}).catch(()=>{});
  }catch(error){outcome.reject(error);}
 });
 await panel.locator('#person-preview').click();
 await ready.promise;
 try{
  await sibling.locator('#return-account').click();
  await Promise.all([page,sibling].map(tab=>waitForOwner(tab,f.credentials.username)));
  assert.ok(await panel.isHidden());
 }finally{resume.resolve();}
 assert.equal(await outcome.promise,409);
 const profiles=()=>page.evaluate(async()=>window.lifestreamAuth.request('/api/admin/v1/people/me',undefined,false,{
  headers:{'x-lifestream-user-context':window.lifestreamUserContext.read().contextRef}}));
 assert.equal((await profiles()).profiles.length,0);
 await choose(page,f.member.username);await waitForOwner(page,f.member.username);
 assert.equal((await profiles()).profiles.length,0);
 assert.doesNotMatch(await page.locator('body').innerText(),/Separate review text/);
 assert.deepEqual(f.errors,[]);
});
