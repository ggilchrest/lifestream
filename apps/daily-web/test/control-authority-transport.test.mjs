// Original Console owner in a deterministic DOM/transport fixture. This is not
// native browser or SharedWorker qualification.
import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {runInNewContext} from 'node:vm';import {Element,settle,id} from './fixtures/daily-owners.mjs';
const source=readFileSync(new URL('../../control-web/audience.js',import.meta.url),'utf8');
test('Console visibility only covers the screen and the shared adapter fails closed until fresh confirmation',async()=>{
 const doc=new Element('document');doc.ownerDocument=doc;doc.hidden=false;doc.documentElement=new Element('html',doc);doc.documentElement.dataset.audienceEnforced='true';
 const main=new Element('main',doc);doc.append(doc.documentElement);doc.documentElement.append(main);doc.createElement=tag=>new Element(tag,doc);
 const win=new EventTarget(),calls=[],streams=[],location={hash:'#people'};
 const localStorage={getItem:name=>name==='lifestream.endpoint-key.v1'?id(8):null};
 class CustomEvent extends Event{constructor(type,options){super(type);this.detail=options?.detail;}}
 let shared=false;
 win.lifestreamAuth={session:{principalId:id(1),sessionId:id(2)},ready:Promise.resolve(),request:async(path,body,write)=>{
  calls.push({path,body,write});
  if(body.operation==='share')shared=true;
  if(body.operation==='resume')shared=false;
  return shared?{enforced:true,privateAllowed:false,classification:'shared',basis:'manual'}:
    {enforced:true,privateAllowed:false,classification:'unknown',basis:'unavailable'};
 }};
 win.lifestreamAuthorityTransport={openAudience:owner=>{assert.equal(owner,null);const stream={close(){this.closed=true;}};streams.push(stream);return stream;}};
 const covered=()=>doc.documentElement.dataset.audienceProtected==='true',operations=()=>calls.map(c=>c.body.operation);
 runInNewContext(source,{window:win,document:doc,location,localStorage,CustomEvent,performance:{now:()=>100},setInterval:()=>1,clearInterval(){},setTimeout:()=>2,clearTimeout(){},console});
 await settle();
 assert.equal(covered(),false,'an administrator may use this display without a private conversation');
 assert.deepEqual(operations(),['open']);
 streams.at(-1).onerror();assert.equal(covered(),true);
 assert.deepEqual(operations(),['open'],'losing the channel never declares a lock or an unlock');
 doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));await settle();
 assert.equal(covered(),true);assert.deepEqual(operations(),['open']);
 doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));await settle();
 assert.equal(covered(),false);assert.deepEqual(operations(),['open','open']);
 const sharing=main.querySelector('[data-audience-shared]').onclick();
 assert.equal(covered(),true,'cover immediately before the server responds');await sharing;
 doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));await settle();
 assert.equal(covered(),true,'returning to the document cannot cancel a share');
 await main.querySelector('[data-audience-resume]').onclick();
 assert.equal(covered(),false);assert.deepEqual(operations(),['open','open','share','open','resume']);
 assert.ok(calls.every(c=>c.path==='/api/runtime/v1/audience/desktop'&&c.write===true&&c.body.browser.bindingKey===id(8)&&c.body.browser.pendingLock===false));
 win.dispatchEvent(new Event('pagehide'));assert.ok(streams.every(s=>s.closed));assert.equal(covered(),true);
});
test('both Console pages load one same-origin adapter before original Audience; urgent gesture ordering remains',()=>{for(const page of ['index.html','security.html']){const html=readFileSync(new URL('../../control-web/'+page,import.meta.url),'utf8');assert.ok(html.indexOf('/daily/owners/authority-transport.js')<html.indexOf('src="audience.js"'));}for(const name of ['../../control-web/urgent-attention.js','../owners/urgent-attention.js']){const js=readFileSync(new URL(name,import.meta.url),'utf8');assert.ok(js.indexOf('await prepareOutput(mode)')<js.indexOf('window.lifestreamAuthorityTransport.openUrgent('));assert.doesNotMatch(js,/new EventSource/);assert.match(js,/Start listening explicitly to retry/);}});
