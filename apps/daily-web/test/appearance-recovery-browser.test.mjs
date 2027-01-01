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

// Read the composed canvas pixels, not the name in Settings. Check broad
// colour classes to tolerate the browser's lighting and colour management.
// Both meshes use the same lighting, camera, animation and renderer path.
async function visibleMesh(page,expected){
 const canvas=page.locator('#native-daily-display canvas');
 await canvas.waitFor();
 assert.equal(await canvas.count(),1);
 // The first scene fades in from the neutral view. A successful save can
 // precede the end of that transition, especially when reopening Daily.
 await page.waitForFunction(()=>{
  const node=document.querySelector('#native-daily-display canvas');
  return node?.dataset.constellationVisible==='true'&&getComputedStyle(node).opacity==='1'&&
   node.getAnimations().every(animation=>animation.playState==='finished');
 });
 const encoded=(await canvas.screenshot()).toString('base64');
 const pixels=await page.evaluate(async source=>{
  const bytes=Uint8Array.from(atob(source),ch=>ch.charCodeAt(0));
  const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
  const target=document.createElement('canvas');
  target.width=bitmap.width;target.height=bitmap.height;
  const context=target.getContext('2d');
  context.drawImage(bitmap,0,0);bitmap.close();
  const {data}=context.getImageData(0,0,target.width,target.height);
  let blue=0,amber=0;
  for(let i=0;i<data.length;i+=4){
   const r=data[i],b=data[i+2];
   if(b>120&&b>r+25)blue++;
   if(r>120&&r>b+25)amber++;
  }
  return {blue,amber,total:data.length/4};
 },encoded);
 const other=expected==='blue'?'amber':'blue';
 assert.ok(pixels[expected]>pixels.total*.02&&pixels[expected]>pixels[other]*3,
  'Expected the '+expected+' mesh in the visible canvas, observed '+JSON.stringify(pixels));
}

test('two Assistants share one Daily renderer path, with explicit override, rollback and restart',options,async t=>{
 const f=await workspaceBrowser(t,{server:{presentationPackages:await appearances(t)}}),{page}=f;
 const second=await f.createAssistant('Second Assistant');
 assert.notEqual(f.assistantId,second);
 await page.goto(f.origin+'/daily/');
 const choice=page.locator('#context-action').getByRole('button',{name:'Choose an Assistant'});
 await choice.waitFor();
 assert.equal(await page.locator('#room-message').isVisible(),false);
 async function use(id,name,opener=page.locator('#choose-assistant')){
  await opener.click();
  const picker=page.locator('#dialog-content .assistant-picker');
  await picker.locator('select').selectOption(id);
  await picker.getByRole('button',{name:'Use for chat',exact:true}).click();
  await page.locator('#assistant-name').filter({hasText:name}).waitFor();
  assert.equal(await page.locator('#assistant-name').textContent(),name);
 }
 async function message(id,text){
  const request=page.waitForRequest(r=>r.url().endsWith('/api/runtime/v1/messages')&&r.method()==='POST');
  await page.locator('#room-message:enabled').fill(text);
  await page.locator('#room-send:enabled').click();
  const body=(await request).postDataJSON();
  assert.equal(body.assistantId,id);
  assert.doesNotMatch(JSON.stringify(body),/blue-sample|amber-sample|model\.gltf|shape\.bin/);
  await page.locator('#room-saved-timeline').getByText('Fixture response: '+text,{exact:true}).waitFor();
 }
 const writes=[];
 page.on('request',r=>{if(r.url().endsWith(root)&&r.method()==='POST')writes.push(r.postDataJSON());});
 await use(f.assistantId,'Sample Assistant',choice);
 await f.ready(page);
 await open(page);await select(page,'blue-sample');
 await applied(page).filter({hasText:/Showing Blue sample/}).waitFor();
 const initial=(await f.post(root)).selection.default;
 assert.equal(initial.id,'blue-sample');
 await page.keyboard.press('Escape');
 await message(f.assistantId,'First screen');
 await visibleMesh(page,'blue');

 await use(second,'Second Assistant');
 await open(page);await select(page,'amber-sample','session');
 await applied(page).filter({hasText:/Showing Amber sample/}).waitFor();
 const selected=(await f.post(root)).selection;
 assert.deepEqual(selected.default,initial);
 assert.equal(selected.override.id,'amber-sample');
 assert.notEqual(selected.override.digest,initial.digest);
 await page.keyboard.press('Escape');
 await message(second,'Second screen');
 await visibleMesh(page,'amber');

 await open(page);
 await choose(page).locator('[data-inherit]:enabled').click();
 await applied(page).filter({hasText:/Showing Blue sample/}).waitFor();
 await page.keyboard.press('Escape');
 await use(f.assistantId,'Sample Assistant');
 await message(f.assistantId,'Return to the saved view');
 await visibleMesh(page,'blue');
 await page.goto('about:blank');
 await f.restart();
 await f.enter();
 await open(page);
 await applied(page).filter({hasText:/Showing Blue sample/}).waitFor();
 const restored=(await f.post(root)).selection;
 assert.deepEqual(restored.default,initial);
 assert.equal(restored.override,null);
 await page.keyboard.press('Escape');
 await visibleMesh(page,'blue');
 assert.deepEqual(writes.map(w=>w.operation??w.scope),['default','session','clearSessionOverride']);
 assert.deepEqual(f.errors,[]);
});

test('a chat-only member can choose either assigned Assistant without seeing other appearances',options,async t=>{
 const f=await workspaceBrowser(t,{server:{presentationPackages:await appearances(t)}});
 const second=await f.createAssistant('Another choice');
 await f.createAssistant('Unassigned Assistant');
 await f.post('/api/auth/v1/permissions',{principalId:f.principalId,assistantId:second,access:'use'});
 const page=await f.open();
 await page.goto(f.origin+'/daily/');
 await page.locator('#auth-username').fill(f.member.username);
 await page.locator('#auth-password').fill(f.member.password);
 await page.locator('#auth-sign-in').click();
 const choice=page.locator('#context-continue');
 await choice.filter({hasText:'Choose an Assistant'}).waitFor();
 await choice.press('Enter');
 const picker=page.locator('#dialog-content .assistant-picker');
 await picker.locator('select').waitFor();
 assert.deepEqual(await picker.locator('option').allTextContents(),['Another choice','Sample Assistant']);
 await picker.locator('select').selectOption(second);
 await picker.getByRole('button',{name:'Use for chat',exact:true}).click();
 await f.ready(page);
 assert.equal(await page.locator('#assistant-name').textContent(),'Another choice');
 assert.equal((await f.post(root,undefined,page)).packages.length,0);
 await chat(page);
 assert.deepEqual(f.errors,[]);
});
