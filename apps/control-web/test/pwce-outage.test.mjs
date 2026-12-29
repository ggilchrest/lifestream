import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {workspaceBrowser} from '../../daily-web/test/fixtures/workspace-browser.mjs';

for(const surface of ['Control','Daily'])test(surface+' retains the action ID through an outage, then reads status without another dispatch',
 {skip:!process.env.PLAYWRIGHT_MODULE,timeout:65000},async t=>{
 const f=await workspaceBrowser(t),{page}=f;
 const id=randomUUID(),entry='/api/authority/v1/assistants/'+f.assistantId+'/tools';
 let disconnected=false,posted=0,reads=0,previews=0,requests=[];
 const capabilityId='pwce.home.light.set-level';
 const descriptor={capabilityId,version:'1.0.0',inputSchema:{properties:{
  siteRef:{type:'string'},targetEntityId:{type:'string'},parameters:{properties:{level:{minimum:0,maximum:1}}}}}};
 const expiresAt=new Date(Date.now()+90000).toISOString();
 await page.route('**/api/authority/v1/assistants/*/tools**',async route=>{
  const request=route.request(),address=new URL(request.url());
  const name=address.pathname.slice(entry.length);
  assert.equal(address.origin,f.origin);assert.ok(address.pathname.startsWith(entry));
  requests.push([request.method(),name]);
  const answer=json=>route.fulfill({status:200,json});
  const offline=()=>route.fulfill({status:503,json:{code:'pwce_status_unavailable',message:'World unavailable.'}});
  if(name==='')return disconnected?offline():answer({providerRef:'pwce',protocol:'canonical',status:'available',
    environmentId:'fixture',actionAdministration:'providerReview',expiresAt,tools:[descriptor]});
  if(name==='/'+capabilityId+'/prepare'){
   previews++;
   assert.equal(request.method(),'POST');
   const {idempotencyKey,input}=request.postDataJSON();
   return answer({idempotencyKey,input,confirmationAvailable:true,preparation:{invocationId:id,confirmationDigest:'a'.repeat(64),
    expiresAt,currentPreview:{disposition:'authorized'}}});
  }
  if(name==='/invocations/'+id+'/confirm'){
   assert.equal(request.method(),'POST');posted++;disconnected=true;return offline();
  }
  if(name==='/invocations/'+id+'/status'){
   assert.equal(request.method(),'GET');reads++;
   return disconnected?offline():answer({invocationId:id,readOnly:true,invocation:{type:'succeeded',invocationId:id}});
  }
  return route.fulfill({status:500,json:{message:'Unexpected request'}});
 });
 if(surface==='Control'){
  await page.locator('#security-reload-assistants').click();
  await page.locator('#security-assistant').selectOption(f.assistantId);
  await page.getByRole('link',{name:'Capabilities & actions',exact:true}).click();
 }else{
  await f.enter();await page.setViewportSize({width:390,height:844});
  await page.goto(f.origin+'/daily/?settings=capabilities');
 }
 const button=name=>page.getByRole('button',{name,exact:true});
 const pane=page.locator('#cap-pwce-workflow'),live=pane.getByRole('status');
 await page.locator('#cap-refresh').click();
 await page.locator('#cap-select').selectOption('0');
 await page.locator('[data-argument=siteRef]').fill('home.one');
 await page.locator('[data-argument=targetEntityId]').fill('light.fixture');
 await page.locator('[data-argument=level]').fill('0.4');
 await page.locator('#cap-prepare').click();
 const run=button('Run reviewed action');await run.waitFor();assert.equal(await run.isDisabled(),true);
 await pane.locator('input[type=checkbox]').focus();
 await page.keyboard.press('Space');await page.keyboard.press('Tab');
 assert.equal(await run.evaluate(b=>b===document.activeElement),true);
 await page.keyboard.press('Enter');
 await pane.getByRole('heading',{name:'3. Check the original attempt',exact:true}).waitFor();
 assert.ok((await pane.innerText()).includes(id));assert.equal(await run.count(),0);
 await button('Check original result').click();
 await live.filter({hasText:/outcome is unconfirmed/i}).waitFor();
 await page.waitForFunction(()=>!document.querySelector('#cap-pwce-workflow').inert);
 assert.match(await live.innerText(),/original|send/i);assert.equal(reads,1);
 await button('Back to action form').click();
 await page.locator('#cap-refresh').click();
 await page.locator('#cap-status').filter({hasText:/unavailable/i}).waitFor();
 await page.locator('#cap-pwce-recent summary').click({timeout:2500});
 const start=requests.length;
 await button('Open original action').click();
 await live.filter({hasText:/outcome is unconfirmed/i}).waitFor({timeout:2500});
 assert.ok((await pane.innerText()).includes(id));assert.equal(await run.count(),0);
 disconnected=false;
 await button('Check original result').click();
 await pane.getByText('succeeded',{exact:true}).waitFor();
 assert.equal(await run.count(),0);
 assert.deepEqual(requests.slice(start),Array.from({length:2},()=>['GET','/invocations/'+id+'/status']));
 assert.equal(posted,1);assert.equal(previews,1);assert.equal(reads,3);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 assert.deepEqual(f.errors,[]);
});
