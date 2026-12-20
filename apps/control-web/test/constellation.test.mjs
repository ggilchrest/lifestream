import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {presentationVendor} from '../../server/src/runtime/presentation-vendor.ts';
import {constellationImage,updateConstellation} from '../constellation.js';

const asset=await readFile(new URL('../constellation.svg',import.meta.url));
test('exact pinned official SVG is embedded in all first-paint styles and the runtime',async()=>{
 assert.equal(createHash('sha256').update(asset).digest('hex'),'4262b792ec95c9a40dafcd2c94d04a04e2c56802c2910843d74ecbfe4490b454');
 assert.deepEqual(Buffer.from(constellationImage.split(',')[1],'base64'),asset);
 for(const file of ['../styles.css','../../daily-web/styles.css','../../ios/web/app.css'])assert.ok((await readFile(new URL(file,import.meta.url),'utf8')).includes(constellationImage),file);
});
test('star requires selected neutral, authorized identity and active playback; reduced motion and retirement rest immediately',()=>{
 const v={selected:true,glow:{material:{opacity:0}}},identity={assistantId:'fixture',endpointId:'fixture'},sample={playing:true,amplitude:.6};
 updateConstellation(v,sample,identity,false);assert.equal(v.glow.material.opacity,.6);
 updateConstellation(v,sample,identity,true);assert.equal(v.glow.material.opacity,0);
 updateConstellation(v,sample,null,false);assert.equal(v.glow.material.opacity,0);
 updateConstellation(v,{playing:false,amplitude:.9},identity,false);assert.equal(v.glow.material.opacity,0);
 v.selected=false;updateConstellation(v,sample,identity,false);assert.equal(v.glow.material.opacity,0);
});
for(const surface of ['control','daily'])test(`real ${surface} runtime: local first paint, pending model, ready fade, envelope and disposal`,{skip:!process.env.PLAYWRIGHT_MODULE},async t=>{
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({channel:'chrome',headless:true});t.after(()=>browser.close());const page=await browser.newPage({viewport:{width:640,height:480}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const control=new URL('../',import.meta.url),daily=new URL('../../daily-web/',import.meta.url);
 await page.route('http://127.0.0.1:9/**',async route=>{const path=new URL(route.request().url()).pathname.slice(1);if(!path)return route.fulfill({contentType:'text/html',body:`<link rel="stylesheet" href="/${surface}/styles.css"><script type="importmap">{"imports":{"three":"/control/three.module.js"}}</script><div class="presentation-stage" style="width:640px;height:480px"><canvas style="width:640px;height:480px"></canvas></div>`});
  const name=path.slice(path.indexOf('/')+1),isDaily=path.startsWith('daily/');const bytes=isDaily?await readFile(new URL(name,daily)):await presentationVendor(name)??await readFile(new URL(name,control));return route.fulfill({contentType:name.endsWith('.css')?'text/css':'text/javascript',body:bytes});});
 await page.goto('http://127.0.0.1:9/');assert.match(await page.locator('.presentation-stage').evaluate(e=>getComputedStyle(e).backgroundImage),/^url\("data:image\/svg\+xml;base64,/);
 const result=await page.evaluate(async surface=>{
  const {PresentationRuntime}=await import(surface==='daily'?'/daily/owners/presentation-runtime.js':'/control/presentation-runtime.js');
  const canvas=document.querySelector('canvas');let sample={playing:false},identity={assistantId:'fixture',endpointId:'fixture'},startRead,releaseRead;
  const pending=new Promise(r=>releaseRead=r),started=new Promise(r=>startRead=r);
  const data=new Float32Array([-1,0,0,1,0,0,0,2,0]),gltf={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],buffers:[{uri:'mesh.bin',byteLength:data.byteLength}],bufferViews:[{buffer:0,byteLength:data.byteLength}],accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[-1,0,0],max:[1,2,0]}]};
  const files=new Map([['model.gltf',new TextEncoder().encode(JSON.stringify(gltf))],['mesh.bin',new Uint8Array(data.buffer)]]);
  const item={id:'synthetic',digest:'a'.repeat(64),label:'Fixture',manifest:{model:'model.gltf',animations:{},framing:{distance:1,targetHeight:.5},capabilities:{lipSync:'amplitude',facialAnimation:false},resources:await Promise.all([...files].map(async([path,bytes])=>({path,bytes:bytes.byteLength,mime:'application/octet-stream',sha256:[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('')})))}};
  const runtime=new PresentationRuntime(canvas,{identity:()=>identity,playback:()=>sample,retrieveResource:async route=>{startRead();await pending;return files.get(route.split('/').pop()).buffer;}});
  const step=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));await runtime.current.ready;await step();
  const initial={id:runtime.current.id,visible:canvas.dataset.constellationVisible,gl:runtime.renderer.getContext().getError()};
  const loading=runtime.prepare(item,new AbortController().signal);await started;const pendingId=runtime.current.id;releaseRead();const model=await loading;runtime.commit(model);const ready={id:runtime.current.id,fade:!!runtime.constellationFade};await step();
  let fetchProgress=null;if(surface==='control'){const progress=[],originalFetch=window.fetch;runtime.retrieveResource=undefined;window.fetch=async(url,options)=>String(url).startsWith('/api/runtime/v1/presentation/resources/')?new Response(files.get(String(url).split('/').pop())):originalFetch(url,options);try{const candidate=await runtime.prepare(item,new AbortController().signal,(received,total)=>progress.push([received,total]));fetchProgress={progress,expected:item.manifest.resources.map(r=>[r.bytes,r.bytes]),current:runtime.current.id,candidate:candidate.id};runtime.release(candidate);}finally{window.fetch=originalFetch;}}
  const selected=await runtime.prepare({id:'neutral',digest:'neutral-v1'});runtime.commit(selected);await step();sample={playing:true,amplitude:.75,trace:'fixture-trace'};await step();const level=selected.glow.material.opacity;
  sample={playing:false};await step();const rest=selected.glow.material.opacity;
  identity=null;sample={playing:true,amplitude:1};await step();const unauthorized=selected.glow.material.opacity;identity={assistantId:'fixture',endpointId:'fixture'};await step();sample={playing:true,amplitude:.6,trace:'new-fixture-trace'};await step();window.constellationRuntime=runtime;return {initial,pendingId,ready,level,rest,unauthorized,fetchProgress};
 },surface);
 assert.deepEqual(result.initial,{id:'neutral',visible:'true',gl:0});assert.equal(result.pendingId,'neutral');assert.deepEqual(result.ready,{id:'synthetic',fade:true});if(surface==='control'){assert.deepEqual(result.fetchProgress.progress,result.fetchProgress.expected);assert.equal(result.fetchProgress.current,'synthetic');assert.equal(result.fetchProgress.candidate,'synthetic');}else assert.equal(result.fetchProgress,null);assert.equal(result.level,.75);assert.equal(result.rest,0);assert.equal(result.unauthorized,0);assert.equal(await page.evaluate(()=>window.constellationRuntime.current.glow.material.opacity),.6);await page.emulateMedia({reducedMotion:'reduce'});await page.waitForFunction(()=>window.constellationRuntime.current.glow.material.opacity===0);assert.equal(await page.evaluate(()=>{window.constellationRuntime.dispose();return document.querySelector('canvas').dataset.constellationVisible;}),'false');assert.deepEqual(errors,[]);
});
for(const {name,index,css,selector} of [{name:'Daily',index:'../../daily-web/index.html',css:'../../daily-web/styles.css',selector:'#activity-panel'},{name:'iOS',index:'../../ios/web/index.html',css:'../../ios/web/app.css',selector:'.stage'}])test(`${name} actual static entry paints local Constellation before application scripts hydrate`,{skip:!process.env.PLAYWRIGHT_MODULE},async t=>{
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({channel:'chrome',headless:true});t.after(()=>browser.close());const page=await browser.newPage({viewport:{width:1200,height:850}});const html=await readFile(new URL(index,import.meta.url)),style=await readFile(new URL(css,import.meta.url));
 await page.route('**/*',async route=>{const path=new URL(route.request().url()).pathname;if(path==='/'||path==='/daily/')return route.fulfill({contentType:'text/html',body:html});if(path.endsWith('.css'))return route.fulfill({contentType:'text/css',body:style});return route.abort();});
 await page.goto('http://127.0.0.1:9/'+(name==='Daily'?'daily/':''));assert.match(await page.locator(selector).evaluate(e=>getComputedStyle(e).backgroundImage),/^url\("data:image\/svg\+xml;base64,/);assert.equal(await page.locator(selector).isVisible(),true);
});
