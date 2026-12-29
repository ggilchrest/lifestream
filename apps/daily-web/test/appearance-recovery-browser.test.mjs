import {test} from 'node:test';
import assert from 'node:assert/strict';
import {workspaceBrowser} from './fixtures/workspace-browser.mjs';
import {appearances} from './fixtures/appearance-package.mjs';

const options={skip:!process.env.PLAYWRIGHT_MODULE,timeout:90000};
const root='/api/runtime/v1/presentation',sharing='/api/auth/v1/appearance-sharing';
const choose=page=>page.locator('.daily-appearance-choices');
const applied=page=>choose(page).locator('[data-applied-status]');
async function open(page){
 await page.locator('#appearance-settings').click();
 await choose(page).locator('[data-apply]:enabled').waitFor();
}
async function select(page,id,scope='default'){
 const panel=choose(page);
 await panel.locator('[aria-label=Appearance]').selectOption(id);
 await panel.locator('[aria-label="Appearance scope"]').selectOption(scope);
 const result=page.waitForResponse(r=>r.url().endsWith(root)&&r.request().method()==='POST');
 await panel.locator('[data-apply]').click();
 const response=await result;
 assert.equal(response.status(),200);
}
async function chat(page){
 await page.locator('#room-message:enabled').fill('Can we keep talking?');
 await page.locator('#room-send:enabled').click();
 await page.locator('#room-saved-timeline').getByText('Fixture response: Can we keep talking?',{exact:true}).waitFor();
}

test('a failed swap retains its last applied appearance and graphics loss has an explicit, nonwriting recovery',options,async t=>{
 const f=await workspaceBrowser(t,{server:{presentationPackages:await appearances(t)}}),{page}=f;
 await f.enter();await open(page);
 await select(page,'blue-sample');
 await applied(page).filter({hasText:/Showing Blue sample/}).waitFor();
 await page.route('**/presentation/resources/amber-sample/model.gltf',r=>r.abort('failed'),{times:1});
 await select(page,'amber-sample');
 await choose(page).locator('[data-selection-status]').filter({hasText:/Appearance saved/}).waitFor();
 assert.match(await applied(page).innerText(),/Showing Blue sample/);
 assert.equal((await f.post(root)).selection.default.id,'amber-sample');
 let writes=0;
 page.on('request',r=>{if(r.url().endsWith(root)&&r.method()==='POST')writes++;});
 await choose(page).getByRole('button',{name:'Restart display'}).click();
 await applied(page).filter({hasText:/Showing Amber sample/}).waitFor();
 const canvas=page.locator('#native-daily-display canvas');
 await page.keyboard.press('Escape');
 assert.equal(await canvas.evaluate(node=>{
  const lose=node.getContext('webgl2')?.getExtension('WEBGL_lose_context');
  if(lose)lose.loseContext();return !!lose;
 }),true);
 await page.locator('#appearance-fallback').waitFor();
 await chat(page);
 await open(page);
 await choose(page).getByRole('button',{name:'Restart display'}).click();
 await applied(page).filter({hasText:/Showing Amber sample/}).waitFor();
 assert.equal(writes,0);
 await page.keyboard.press('Escape');
 await canvas.waitFor();
 assert.equal(await canvas.count(),1);
 await page.reload();await f.ready(page);await open(page);
 await applied(page).filter({hasText:/Showing Amber sample/}).waitFor();
 assert.deepEqual(f.errors,[]);
});

test('a member cannot apply a shared catalog response that finishes after withdrawal',options,async t=>{
 const f=await workspaceBrowser(t,{server:{presentationPackages:await appearances(t)}});
 await f.enter();
 const change=async shared=>{
  const info=(await f.post(sharing)).sharing;
  const {id,digest}=info.packages[0];
  await f.post(sharing,{id,digest,shared,expectedRevision:info.revision,principalId:f.principalId});
 };
 await change(true);
 const page=await f.open();
 await f.enter(page,f.member);await open(page);
 const waiting=Promise.withResolvers(),resume=Promise.withResolvers();
 await page.route('**/presentation/resources/blue-sample/model.gltf',async route=>{
  const response=await route.fetch();waiting.resolve(response.status());await resume.promise;
  await route.fulfill({response});
 },{times:1});
 try{
  await select(page,'blue-sample');
  assert.equal(await waiting.promise,200);
  await change(false);
  await page.evaluate(()=>{
   window.appliedNames=[];
   const pane=document.querySelector('[data-applied-status]');
   new MutationObserver(()=>window.appliedNames.push(pane.textContent)).observe(pane,{subtree:true,childList:true,characterData:true});
  });
 }finally{resume.resolve();}
 await choose(page).locator('option[value=blue-sample]').waitFor({state:'detached'});
 assert.doesNotMatch(await choose(page).innerText(),/Blue sample/);
 assert.doesNotMatch(await page.evaluate(()=>window.appliedNames.join(' ')),/Blue sample/);
 await page.keyboard.press('Escape');
 await chat(page);
 assert.equal((await f.post(root,undefined,page)).packages.length,0);
 assert.equal((await f.post('/api/auth/v1/accounts')).accounts.find(a=>a.principalId===f.principalId).assistantIds[0],f.assistantId);
 assert.deepEqual(f.errors,[]);
});

test('Daily previews the applied animation, gaze, idle fallback and reduced motion without writes or speech',options,async t=>{
 const f=await workspaceBrowser(t,{server:{presentationPackages:await appearances(t)}}),{page}=f;
 await page.emulateMedia({reducedMotion:'reduce'});
 await f.enter();await open(page);await select(page,'blue-sample');
 await applied(page).filter({hasText:/Showing Blue sample/}).waitFor();
 const panel=choose(page),status=panel.locator('[data-preview-status]');
 const changes=[];
 page.on('request',r=>{if(r.method()==='POST'&&[root,'/api/runtime/v1/tts'].some(p=>r.url().endsWith(p)))changes.push(new URL(r.url()).pathname);});
 await panel.getByText('Preview animations',{exact:true}).click();
 await panel.locator('[data-motion-status]').filter({hasText:/Reduced motion on/}).waitFor();
 for(const state of ['idle','listening','preparing','speaking','interrupted','working','waiting','failure']){
  await panel.getByLabel('Animation preview state').selectOption(state);
  await panel.locator('[data-preview]').click();
  await status.filter({hasText:'Preview '+state}).waitFor();
  assert.match(await status.textContent(),state==='idle'?/declared animation/:/idle animation fallback/);
 }
 await panel.getByLabel('Face preview motion').selectOption('left');
 await panel.locator('[data-face-preview]').click();
 await status.filter({hasText:/Face preview.*left/}).waitFor();
 await panel.locator('[data-end-preview]').click();
 await status.filter({hasText:/Preview ended/}).waitFor();
 await page.keyboard.press('Escape');await f.capture('appearance-recovered');
 assert.deepEqual(changes,[]);
 assert.deepEqual(f.errors,[]);
});
