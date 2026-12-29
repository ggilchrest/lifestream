import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {endpointFromArguments,connectionPage}=createRequire(import.meta.url)('../connection-status.cjs');
test('packaged and development entrypoints select the same explicit loopback endpoint',()=>{
 const url='http://127.0.0.1:43199/control/#account';
 assert.equal(endpointFromArguments(['app','--url',url],false).endpoint.href,url);
 assert.equal(endpointFromArguments(['electron','main.cjs','--url',url],true).endpoint.href,url);
 assert.equal(endpointFromArguments(['app'],false).endpoint.origin,'http://127.0.0.1:43182');
 for(const value of ['https://127.0.0.1:43182/control/','http://example.com:43182/control/','http://u:p@localhost:43182/control/','http://localhost:43182/other/','http://localhost:43182/control/?token=x',undefined])assert.throws(()=>endpointFromArguments(['app','--url',value],false));
});
test('offline page has a same-endpoint retry and safely renders a hostile fragment without scripts',()=>{
 const {endpoint}=endpointFromArguments(['app','--url','http://localhost:43182/control/#<img src=x onerror=alert(1)>'],false),html=decodeURIComponent(connectionPage(endpoint).split(',').slice(1).join(','));
 assert.ok(html.includes('Retry connection'));
 assert.ok(html.includes("default-src 'none'"));
 assert.ok(!html.includes('<script'));
 assert.ok(!html.includes('<img'));
 assert.match(html,/href="http:\/\/localhost:43182\/control\/#/);
 assert.equal((html.match(/<a /g)||[]).length,1);
});

test('unsubscribing and a newer lock override an earlier pending unlocked read',async()=>{
 const {readFile}=await import('node:fs/promises');
 const {runInNewContext}=await import('node:vm');
 const {EventEmitter}=await import('node:events');
 const ipcRenderer=new EventEmitter(),waiters=[];
 ipcRenderer.invoke=name=>new Promise(resolve=>{assert.equal(name,'privacy-lock-state');waiters.push(resolve);});
 let surface;
 const contextBridge={exposeInMainWorld(name,value){assert.equal(name,'lifestreamDesktop');surface=value;}};
 runInNewContext(await readFile(new URL('../preload.cjs',import.meta.url),'utf8'),{
  require(name){assert.equal(name,'electron');return {contextBridge,ipcRenderer};}
 });
 const observed=[];
 const end=surface.onPrivacyLock(value=>observed.push(value));
 surface.onPrivacyLock(value=>observed.push(value))();
 ipcRenderer.emit('privacy-lock',{},true);
 for(const resolve of waiters)resolve(false);
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(observed,[true]);
 end();
 assert.equal(ipcRenderer.listenerCount('privacy-lock'),0);
});
