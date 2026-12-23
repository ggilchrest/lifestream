import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

// Only the graphics driver and server responses are synthetic. Both actual
// presentation owners must retire revoked models, including pending loads.
const graphics=`
export class PresentationRuntime {
 constructor(){ window.renderer=this; this.current={id:'neutral'}; }
 setVisible(){} setMouthSettings(){} release(){}
 dispose(){ this.disposed=true; }
 async prepare(item,signal){
  if(window.hold)await new Promise(resolve=>{window.releaseModel=resolve;window.pendingSignal=signal;});
  return item;
 }
 commit(item){window.commits.push(item.id);this.current=item;}
}`;

for(const surface of ['control','daily'])test(surface+' drops withdrawn shared appearances without saving a new preference',{
 skip:!process.env.PLAYWRIGHT_MODULE, timeout:30000
},async t=>{
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
 const browser=await chromium.launch({channel:'chrome',headless:true});
 t.after(()=>browser.close());
 const page=await browser.newPage(),errors=[];
 page.setDefaultTimeout(5000);
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('http://127.0.0.1:19192/**',async route=>{
  const name=new URL(route.request().url()).pathname;
  if(name==='/')return route.fulfill({contentType:'text/html',body:'<main><div class="room-layout"></div></main><aside></aside>'});
  if(!/^\/(control|daily\/owners)\/[a-z-]+\.js$/.test(name))return route.abort();
  const path=name.replace('/daily/owners/','../owners/').replace('/control/','../../control-web/');
  const body=name.endsWith('/presentation-runtime.js')?graphics:await readFile(new URL(path,import.meta.url));
  return route.fulfill({contentType:'text/javascript',body});
 });
 await page.goto('http://127.0.0.1:19192/#conversation');
 await page.clock.install();
 await page.evaluate(async surface=>{
  const {installPresentation}=await import(surface==='control'?'/control/presentation.js':'/daily/owners/presentation.js');
  const neutral={id:'neutral',digest:'neutral-v1',label:'Constellation'};
  const item={id:'aspen',digest:'digest1',label:'Shared model',manifest:{capabilities:{lipSync:'none'}}};
  window.lifestreamAuth={session:{principalId:'synthetic'}};
  window.lifestreamUserContext={read:()=>({}),readScopeState:()=>({phase:'ready',busy:false})};
  window.commits=[];window.writes=0;window.reads=0;window.shared=true;
  const api=async(_path,options)=>{
   if(options?.method==='POST')window.writes++;
   window.reads++;
   return {neutral,endpointId:'synthetic-device',selection:{default:window.shared?item:neutral},
    packages:window.shared?[item]:[],sharedCatalog:window.shared};
  };
  const dailyView=surface==='daily';
  window.presentation=installPresentation({dailyView,anchor:document.querySelector('main'),api,
   playback:()=>({playing:false}),identity:()=>({assistantId:'assistant'}),busy:()=>window.busy});
  if(dailyView){
   window.presentation.setDisplayVisible(true);
   window.presentation.mountChoices(document.querySelector('aside'));
  }else window.presentation.refresh();
 },surface);
 await page.waitForFunction(()=>window.renderer?.current.id==='aspen');
 if(surface==='daily'){
  await page.evaluate(()=>window.presentation.setDisplayVisible(false));
  assert.equal(await page.locator('canvas').isHidden(),true);
  await page.evaluate(()=>window.presentation.setDisplayVisible(true));
  await page.waitForFunction(()=>!document.querySelector('canvas').hidden);
 }
 const initial=await page.evaluate(()=>window.reads);
 await page.clock.fastForward(10000);
 assert.equal(await page.evaluate(()=>window.reads),initial+1);
 assert.deepEqual(await page.evaluate(()=>window.commits),['aspen']);
 await page.evaluate(()=>{window.old=window.renderer;window.busy=true;window.shared=false;});
 await page.clock.fastForward(10000);
 await page.waitForFunction(()=>window.old.disposed&&window.renderer.current.id==='neutral');
 assert.equal(await page.getByLabel('Appearance',{exact:true}).inputValue(),'neutral');
 assert.equal(await page.getByRole('option',{name:'Shared model'}).count(),0);

 await page.evaluate(()=>{window.busy=false;window.shared=true;window.hold=true;window.presentation.refresh();});
 await page.waitForFunction(()=>!!window.releaseModel);
 await page.evaluate(()=>{window.shared=false;});
 await page.clock.fastForward(10000);
 await page.waitForFunction(()=>window.pendingSignal.aborted&&window.renderer.current.id==='neutral');
 await page.evaluate(()=>window.releaseModel());
 const after=await page.evaluate(()=>window.reads);
 await page.clock.fastForward(20000);
 assert.equal(await page.evaluate(()=>window.reads),after);
 assert.deepEqual(await page.evaluate(()=>window.commits),['aspen']);
 assert.equal(await page.evaluate(()=>window.writes),0);
 assert.deepEqual(errors,[]);
});
