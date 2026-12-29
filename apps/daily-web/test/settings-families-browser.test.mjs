import {test} from 'node:test';
import assert from 'node:assert/strict';
import {workspaceBrowser} from './fixtures/workspace-browser.mjs';
import {settingsMigrations} from '../owners/settings-migration.js';

const options={skip:!process.env.PLAYWRIGHT_MODULE,timeout:300000};
const advanced=page=>page.locator('#settings-advanced');
const results=page=>advanced(page).locator('[aria-label="Settings search results"]');
const row=(page,id)=>results(page).locator('[data-settings-family="'+id+'"]');
const button=(page,route)=>row(page,route.family).locator('button[data-settings-destination="'+route.destination+'"]');
const dialog=page=>page.locator('#workspace-dialog');
async function directory(page){
 await page.locator('#open-settings').click();
 await advanced(page).locator('summary').first().click();
 await advanced(page).locator('input[type=search]:enabled').first().waitFor();
}
function inspectDirectory(page){
 return results(page).locator('[data-settings-family]').evaluateAll(rows=>rows.map(n=>[n.dataset.settingsFamily,
  [...n.querySelectorAll('button')].map(b=>b.dataset.settingsDestination)]));
}

test('Daily Settings opens authorized families using their own production controls',options,async t=>{
 const f=await workspaceBrowser(t,{server:{conversationDeliverySchemaPlan:'conversation-delivery/1'}});
 const {page}=f,bad=[],writes=[];
 page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('reactions'))bad.push([new URL(r.url()).pathname,r.status()]);});
 await f.enter();
 await directory(page);
 const seen=await inspectDirectory(page);
 t.diagnostic(JSON.stringify({seen,errors:f.errors,bad}));
 assert.equal(seen.length,31);
 assert.equal(seen.flatMap(row=>row[1]).length,34);
 page.on('request',req=>{
  if(req.method()==='GET'||req.method()==='HEAD')return;
  let data;try{data=req.postDataJSON();}catch{}
  writes.push([new URL(req.url()).pathname,data?.operation??data?.request?.operation??'unspecified']);
 });
 for(const route of settingsMigrations.filter(route=>!['account','conversation','session','replyPreferences','discoveryPolicy','voiceCandidates','camera'].includes(route.name))){
  await t.test(route.family+' · '+route.destination,async()=>{
   if(!await button(page,route).count())await advanced(page).getByRole('button',{name:'Check current availability'}).click();
   await button(page,route).click();
   const panel=dialog(page).locator('[data-family="'+route.family+'"][data-destination="'+route.destination+'"]');
   try{
    await panel.locator('.workflow-content:not([inert])').waitFor({timeout:4500});
    assert.ok(await panel.locator('button, input, select, details').count()>0);
    assert.ok((await panel.locator('.workflow-owner').innerText()).includes('fixture-owner'));
    const dimensions=await panel.evaluate(node=>[node.scrollWidth,node.clientWidth,
      [...node.querySelectorAll('*')].filter(el=>el.getBoundingClientRect().right>node.getBoundingClientRect().right+1||el.clientWidth&&el.scrollWidth>el.clientWidth+1)
       .slice(-3).map(el=>[el.tagName,el.id,el.className,getComputedStyle(el).margin,el.clientWidth,el.scrollWidth])]);
    assert.ok(dimensions[0]-dimensions[1]<=2,'overflow '+dimensions);
    if(route.name==='initiativePolicy')assert.equal(await panel.locator('[data-path]').count(),33);
   }catch(error){
    t.diagnostic(JSON.stringify({route:route.name,bad:bad.slice(-4),errors:f.errors,text:(await dialog(page).innerText()).slice(0,295)}));
    throw error;
   }finally{
    if(await dialog(page).isVisible())await page.locator('#close-dialog').click();
    await dialog(page).waitFor({state:'hidden',timeout:3000});
   }
  });
 }
 t.diagnostic(JSON.stringify({bad,writes}));
 assert.deepEqual(f.errors,[]);
 assert.equal(writes.filter(([,op])=>!['inspect','list','page','read','historyChanges','unsettledSubmissions'].includes(op)).length,0);
});

const keyOwners={
 voiceCandidates:'.assistant-voice[open] [data-daily-voice-candidates]',
 replyPreferences:'[data-reply-preferences]',discoveryPolicy:'[data-discovery-policy]',
 session:'#session-audience',account:'#native-account-dialog[open]',conversation:'#room-message',
 camera:'#workspace-dialog[open] #dialog-content button'
};
test('the remaining seven families reach the original account, chat, appearance, speech, session and policy owners',options,async t=>{
 const f=await workspaceBrowser(t),{page}=f;
 for(const route of settingsMigrations.filter(r=>r.name in keyOwners))await t.test(route.family+' · '+route.name,async()=>{
  await f.enter();await directory(page);
  await button(page,route).click();
  try{
   await page.locator(keyOwners[route.name]).first().waitFor({timeout:4500});
   if(route.name==='conversation')assert.equal(await page.locator('#native-settings-dialog').isVisible(),false);
   if(route.name==='session')assert.equal(await page.evaluate(()=>document.activeElement.id),'session-audience');
   if(route.name==='camera')await page.getByRole('button',{name:'Review camera consent'}).waitFor();
  }catch(error){
   t.diagnostic(JSON.stringify({name:route.name,errors:f.errors,open:await page.locator('dialog[open]').evaluateAll(nodes=>nodes.map(n=>[n.id,n.innerText.slice(0,245)]))}));
   throw error;
  }
 });
 assert.deepEqual(f.errors,[]);
});

test('a saved destination restores its exact owner after scope resolution and survives 390px reflow',options,async t=>{
 const f=await workspaceBrowser(t),{page}=f;
 await f.enter();
 await page.setViewportSize({width:390,height:844});
 for(const destination of new Set(settingsMigrations.map(r=>r.destination))){
  await t.test(destination,async()=>{
   await page.goto(f.origin+'/daily/?settings='+destination);
   await f.ready(page);
   const expected=destination==='conversation'?'#room-message:focus':
    destination==='voice'?keyOwners.voiceCandidates:destination==='account'?keyOwners.account:
    destination==='settings'?keyOwners.replyPreferences:destination==='discovery'?keyOwners.discoveryPolicy:
    destination==='session'?'#session-audience:focus':'#workspace-dialog[open] [data-destination="'+destination+'"] .workflow-content:not([inert])';
   try{
    await page.locator(expected).first().waitFor({timeout:5000});
    const sizes=await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth,
      ...[...document.querySelectorAll('dialog[open]')].map(d=>d.scrollWidth-d.clientWidth)]);
    assert.equal(sizes[0],sizes[1]);
    assert.ok(sizes.slice(2).every(n=>n<=2),JSON.stringify(sizes));
   }catch(error){
    t.diagnostic(JSON.stringify({destination,errors:f.errors,body:(await page.locator('body').innerText()).slice(-360)}));throw error;
   }
  });
 }
 assert.deepEqual(f.errors,[]);
});
