import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const web=fileURLToPath(new URL('../web/',import.meta.url));
const shots=process.env.LAYOUT_SCREENSHOTS;
const paint=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));

test('the native view and the CSS viewport use a single safe area for taps',async()=>{
 const config=JSON.parse(await readFile(new URL('../capacitor.config.json',import.meta.url),'utf8'));
 const html=await readFile(join(web,'index.html'),'utf8'),css=await readFile(join(web,'app.css'),'utf8');
 assert.equal(config.ios.contentInset,'never','automatic native padding adds a second inset to the touch origin');
 assert.match(html,/viewport-fit=cover/);
 for(const side of ['top','bottom','left','right'])assert.ok(css.includes('env(safe-area-inset-'+side+')'));
});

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
   const privacy=page.locator('#privacy');
   const protectedText='Unknown/shared · private context withheld';
   const checkPrivacy=async (expected,others)=>{
    await paint(page);
    assert.equal(await privacy.count(),1);
    assert.equal(await privacy.textContent(),expected);
    assert.ok(await privacy.isVisible(),'the audience status must stay visible');
    const label=await privacy.boundingBox();
    assert.ok(label.x>=0&&label.y>=0&&label.x+label.width<=width+1&&label.y+label.height<=height+1);
    for(const other of others){
     const box=await page.locator(other).boundingBox();
     assert.ok(box,other+' must remain visible');
     assert.ok(label.x+label.width<=box.x||box.x+box.width<=label.x||
               label.y+label.height<=box.y||box.y+box.height<=label.y,other+' must not cover audience status');
    }
   };
   await checkPrivacy('Personal session open',['#open-settings','#connection-indicator']);
   const fits=await page.locator('#text-input').evaluate(el=>el.scrollHeight<=el.clientHeight+1);
   assert.ok(fits,'the empty composer prompt fits beside all three speech and send controls');
   await shot('normal');
   await toggle.tap();await paint(page);
   assert.equal(await avatar.isVisible(),false);
   assert.equal(await toggle.getAttribute('aria-expanded'),'false');
   assert.ok((await transcript.boundingBox()).height>=chat.height+original.height-1);
   await checkPrivacy('Personal session open',['#open-settings','#toggle-conversation-top']);
   await privacy.evaluate((el,value)=>{el.textContent=value;},protectedText);
   await checkPrivacy(protectedText,['#open-settings','#toggle-conversation-top']);
   await shot('collapsed');
   await toggle.tap();await restored();
   assert.equal(await toggle.getAttribute('aria-expanded'),'true');
   await tapAvatar(2);assert.equal(await exit.isVisible(),false);
   await tapAvatar(1);await paint(page);
   assert.deepEqual(await avatar.boundingBox(),{x:0,y:0,width,height});
   assert.ok(await exit.isVisible());assert.equal(await transcript.isVisible(),false);
   const activeControls=['#stop','#finish-speech','#exit-avatar-fullscreen'];
   await checkPrivacy(protectedText,activeControls);
   const audit=page.locator('#audit-indicator');
   await audit.evaluate(el=>{el.hidden=false;});
   await checkPrivacy(protectedText,[...activeControls,'#audit-indicator']);
   await privacy.evaluate(el=>{el.textContent='Personal session open';});
   await checkPrivacy('Personal session open',[...activeControls,'#audit-indicator']);
   await audit.evaluate(el=>{el.hidden=true;});
   await shot('fullscreen');
   await page.locator('#stop').tap();await page.locator('#stop').waitFor({state:'hidden'});
   // In landscape the center tap lands directly above the collapse button.
   await tapAvatar(3);await restored();
   await checkPrivacy('Personal session open',['#open-settings','#toggle-conversation-top']);
   await tapAvatar(3);await exit.tap();await restored();
   // The WebView must be able to hit Close even while the rendering
   // surface is unavailable for gestures. Check the icon and its padding.
   await tapAvatar(3);await paint(page);
   const surface=page.locator('#avatar-viewport');
   await surface.evaluate(el=>{el.inert=true;});
   const hits=await exit.evaluate(button=>{
    const {x,y,width,height}=button.getBoundingClientRect();
    return [0.16,0.5,0.84].map(dx=>document.elementFromPoint(x+width*dx,y+height/2)===button);
   });
   assert.deepEqual(hits,[true,true,true],'full-screen exit must receive touches independently of the renderer');
   await exit.tap();
   await surface.evaluate(el=>{el.inert=false;});
   await restored();
   // A short WebView touch can arrive without a compatibility click.
   await tapAvatar(3);await paint(page);
   const touchExit=mode=>exit.evaluate((button,mode)=>{
    const rect=button.getBoundingClientRect();
    const point={identifier:1,clientX:rect.x+22,clientY:rect.y+22};
    window.exitTouch={clientX:point.clientX,clientY:point.clientY};
    const dispatch=(name,touches,changedTouches)=>{
     const event=new Event(name,{bubbles:true,cancelable:true});
     Object.assign(event,{touches,changedTouches});
     button.dispatchEvent(event);
     return event.defaultPrevented;
    };
    const second={...point,identifier:2};
    const start=mode==='multiple'?[point,second]:[point];
    dispatch('touchstart',start,start);
    if(mode==='cancel')dispatch('touchcancel',[],[point]);
    if(mode==='drag')dispatch('touchmove',[{...point,clientX:point.clientX+18}],[point]);
    return dispatch('touchend',[],mode==='other'?[second]:[point]);
   },mode);
   for(const mode of ['cancel','multiple','drag','other']){
    await touchExit(mode);
    assert.ok(await exit.isVisible(),mode+' should not close the display');
   }
   assert.equal(await touchExit('tap'),true,'consume a single touch without relying on a later click');
   await restored();
   // WKWebView can send a legacy click to Settings at the former Close
   // position. A new tap or keyboard activation still belongs to Settings.
   const settings=page.locator('#open-settings');
   await settings.evaluate(el=>{window.settingsTaps=0;el.onclick=()=>{window.settingsTaps++;};});
   const delayedClick=()=>settings.evaluate(el=>{
    const point=window.exitTouch;
    el.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1,...point}));
    return window.settingsTaps;
   });
   assert.equal(await delayedClick(),0,'closing the avatar must not also open Settings');
   await settings.tap();
   assert.equal(await page.evaluate(()=>window.settingsTaps),1);
   await tapAvatar(3);await paint(page);
   await touchExit('tap');await restored();
   await settings.press('Enter');
   assert.equal(await page.evaluate(()=>window.settingsTaps),2,'keyboard activation stays available');
   await tapAvatar(3);await paint(page);
   await touchExit('tap');await restored();
   await settings.tap();
   assert.equal(await page.evaluate(()=>window.settingsTaps),3,'a later deliberate tap must work');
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
