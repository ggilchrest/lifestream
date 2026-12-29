import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const web=fileURLToPath(new URL('../web/',import.meta.url));
const shots=process.env.LAYOUT_SCREENSHOTS;
const paint=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));

async function fixture(){
 const html=await readFile(join(web,'index.html'),'utf8'),css=await readFile(join(web,'app.css'),'utf8');
 const {outputFiles}=await build({bundle:true,write:false,stdin:{resolveDir:web,contents:`
  import {installConversationViewport} from './conversation-viewport.js';
  import {appendConversationMessage,trackConversationViewport} from './conversation-render.js';
  const $=id=>document.getElementById(id);
  window.hides=0;
  const viewport=installConversationViewport({getRenderer:()=>null,onHide(){window.hides++;}});
  window.retire=viewport.replaceCanvas;
  window.showSettings=()=>{
   viewport.suspend();$('main-pane').hidden=true;$('settings-pane').hidden=false;
   // A late gesture must not reopen the avatar over Settings.
   $('avatar').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));
   return viewport.visible;
  };
  document.documentElement.dataset.shortChat=String(innerHeight<=460);
  document.documentElement.style.setProperty('--chat-height',innerHeight+'px');
  $('intro').hidden=true;$('privacy').textContent='Personal session open';$('status').textContent='Listening';
  $('start').hidden=true;
  for(const id of ['stop','finish-speech']){$(id).hidden=false;$(id).disabled=false;}
  $('stop').onclick=()=>{$('stop').hidden=true;$('finish-speech').hidden=true;};
  trackConversationViewport($('transcript'));
  for(let i=0;i<24;i++)appendConversationMessage($('transcript'),{role:i%2?'assistant':'user',trace:String(i),text:'Conversation message '+i});
 `}});
 return {html:html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/,'')
  .replace('<link rel="stylesheet" href="app.css">',()=>'<style>'+css+'</style>')
  .replace('<script type="module" src="app.js"></script>',''),content:outputFiles[0].text};
}

for(const engine of process.env.IOS_VIEWPORT_WEBKIT==='1'?['chromium','webkit']:['chromium']){
 test('avatar toggles preserve conversation, controls and reading position in '+engine,{timeout:60000},async t=>{
  const playwright=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
  const browser=await playwright[engine].launch(engine==='chromium'?{channel:'chrome'}:{});
  t.after(()=>browser.close());
  const {html,content}=await fixture();
  if(shots)await mkdir(shots,{recursive:true});
  for(const [width,height,colorScheme] of [[320,568,'light'],[390,844,'dark'],[844,390,'dark']]){
   const page=await browser.newPage({viewport:{width,height},colorScheme,isMobile:true,hasTouch:true,offline:true});
   const shot=mode=>shots&&page.screenshot({path:join(shots,`avatar-${engine}-${width}x${height}-${mode}.png`)});
   await page.setContent(html);await page.addScriptTag({content});await paint(page);
   const avatar=page.locator('#avatar'),toggle=page.locator('#toggle-conversation-top');
   const transcript=page.locator('#transcript'),exit=page.locator('#exit-avatar-fullscreen');
   const tapAvatar=async count=>{
    const {x,y,width,height}=await avatar.boundingBox();
    for(let i=0;i<count;i++)await page.touchscreen.tap(x+width/2,y+height/2);
   };
   const original=await avatar.boundingBox(),chat=await transcript.boundingBox(),handle=await toggle.boundingBox();
   assert.ok(original.width>0&&original.height>0&&original.height<height);
   assert.ok(handle.width>=44&&handle.height>=44&&Math.abs(handle.x+handle.width/2-width/2)<1);
   await transcript.evaluate(el=>{el.scrollTop=120;});await paint(page);
   const restored=async()=>{
    await paint(page);
    assert.deepEqual(await avatar.boundingBox(),original);
    assert.equal(await transcript.evaluate(el=>el.scrollTop),120);
    assert.equal(await exit.isVisible(),false);
   };
   await shot('normal');
   await toggle.tap();await paint(page);
   assert.equal(await avatar.isVisible(),false);
   assert.equal(await toggle.getAttribute('aria-expanded'),'false');
   assert.ok((await transcript.boundingBox()).height>=chat.height+original.height-1);
   await shot('collapsed');
   await toggle.tap();await restored();
   assert.equal(await toggle.getAttribute('aria-expanded'),'true');
   await tapAvatar(2);assert.equal(await exit.isVisible(),false);
   await tapAvatar(1);await paint(page);
   assert.deepEqual(await avatar.boundingBox(),{x:0,y:0,width,height});
   assert.ok(await exit.isVisible());assert.equal(await transcript.isVisible(),false);
   await shot('fullscreen');
   await page.locator('#stop').tap();await page.locator('#stop').waitFor({state:'hidden'});
   // In landscape the center tap lands directly above the collapse button.
   await tapAvatar(3);await restored();
   await tapAvatar(3);await exit.tap();await restored();
   await tapAvatar(3);assert.ok(await exit.isVisible());
   await page.evaluate(()=>window.retire());await restored();
   await tapAvatar(3);assert.ok(await exit.isVisible());
   await page.keyboard.press('Escape');await restored();
   await tapAvatar(3);
   assert.equal(await page.evaluate(()=>window.showSettings()),false);
   assert.equal(await page.evaluate(()=>window.hides),2);
   assert.ok(await page.locator('#settings-pane').isVisible());
   assert.equal(await page.evaluate(()=>document.body.classList.contains('avatar-fullscreen')),false);
   await page.close();
  }
 });
}
