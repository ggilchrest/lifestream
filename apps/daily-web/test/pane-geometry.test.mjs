import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInThisContext} from 'node:vm';
import {createPaneGeometryController} from '../owners/pane-geometry.js';
import {unifiedDesktopConsumerPins,admitUnifiedDesktopProducer} from '../owners/unified-desktop-contracts.js';

// Execute the original preference/geometry functions in this realm. Only their
// browser import graph is omitted; no persistence, normalization or math is mocked.
const shell=readFileSync(new URL('../owners/shell.js',import.meta.url),'utf8');
const original=runInThisContext('(function(unifiedDesktopConsumerPins,admitUnifiedDesktopProducer){'+shell.slice(shell.indexOf('const pin ='),shell.indexOf('// Only a current response')).replaceAll('export ','')+';return {createShellPreferences,shellPaneGeometry,shellPaneResizeWidth,normalizeShellPreferences,defaultShellPreferences};})')(unifiedDesktopConsumerPins,admitUnifiedDesktopProducer);
const id=n=>`${String(n).padStart(8,'0')}-1111-4111-8111-111111111111`;
function fixture({width=1440,storageThrows=false}={}){
 const records=new Map(),writes=[],views=[];
 const storage={getItem:key=>{if(storageThrows)throw Error('Storage unavailable');return records.get(key)??null;},setItem:(key,value)=>{if(storageThrows)throw Error('Storage unavailable');records.set(key,value);writes.push({key,value});}};
 const preferences=original.createShellPreferences({storage});
 let binding={actorId:id(1),effectiveUserId:id(2),sessionId:id(3),contextRef:id(4),contextGeneration:1,authorityRevision:1,endpointId:id(5),endpointRevision:2,sessionRevision:3,epoch:0,authOwner:{},authSession:{},contextOwner:{},envelope:{},projectionOwner:{}};
 const bind=()=>preferences.bind({actorId:binding.actorId,effectiveUserId:binding.effectiveUserId,endpointRef:binding.endpointId});bind();
 const f={preferences,records,writes,views,get binding(){return binding;},set binding(value){binding=value;},width,scopeHook:null,updateHook:null,bind};
 const owner={snapshot:()=>preferences.snapshot(),update:(value,generation)=>f.updateHook?f.updateHook(value,generation):preferences.update(value,generation)};
 f.controller=createPaneGeometryController({preferences:owner,scope:()=>f.scopeHook?f.scopeHook():binding,viewportWidth:()=>f.width,geometry:original.shellPaneGeometry,resizeWidth:original.shellPaneResizeWidth,normalize:original.normalizeShellPreferences,defaults:original.defaultShellPreferences,onChange:view=>views.push(view)});
 f.update=change=>{const s=preferences.snapshot();change(s.values);return preferences.update(s.values,s.generation);};
 return f;
}

test('keyboard uses original visible geometry, bounds, direction and generation-backed persistence',()=>{
 const f=fixture(),c=f.controller;assert.equal(c.read().mode,'split');assert.deepEqual(c.key('sidebarWidth','ArrowRight'),{handled:true,accepted:true});assert.equal(f.preferences.snapshot().values.layout.sidebarWidth,272);
 c.key('sidebarWidth','Home');assert.equal(c.read().sidebarWidth,220);c.key('sidebarWidth','End');assert.equal(c.read().sidebarWidth,320);
 c.key('activityWidth','End');assert.equal(c.read().activityWidth,c.read().separators.activityWidth.max);const before=c.read().activityWidth;c.key('activityWidth','ArrowRight');assert.equal(c.read().activityWidth,before-16);c.key('activityWidth','Home');assert.equal(c.read().activityWidth,420);
 const count=f.writes.length;assert.deepEqual(c.key('activityWidth','Home'),{handled:true,accepted:false});assert.equal(f.writes.length,count,'Unchanged geometry is not persisted again');assert.deepEqual(c.key('sidebarWidth','Enter'),{handled:false,accepted:false});
});

test('pointer starts at clamped visible width and applies cumulative movement once',()=>{
 const f=fixture(),c=f.controller;f.update(v=>{v.layout.activityWidth=960;});assert.equal(c.read().activityWidth,744);assert.equal(c.beginDrag('activityWidth',{pointerId:7,clientX:500}),true);
 assert.equal(c.moveDrag({pointerId:7,clientX:501}),true);assert.equal(c.read().activityWidth,743,'First pixel changes actual displayed pane, not offscreen stored width');
 assert.equal(c.moveDrag({pointerId:7,clientX:450}),true);assert.equal(c.read().activityWidth,744,'Original viewport bound remains authoritative');
 assert.equal(c.moveDrag({pointerId:7,clientX:550}),true);assert.equal(c.read().activityWidth,694);assert.equal(c.moveDrag({pointerId:7,clientX:560}),true);assert.equal(c.read().activityWidth,684,'Movement stays relative to the original visible width, not the last event');
 assert.equal(c.endDrag({pointerId:7}),true);const count=f.writes.length;assert.equal(c.moveDrag({pointerId:7,clientX:0}),false);assert.equal(f.writes.length,count);
});

test('external preference/Theme revision cancels a stale drag instead of overwriting it',()=>{
 const f=fixture(),c=f.controller;c.beginDrag('sidebarWidth',{pointerId:1,clientX:100});assert.equal(c.moveDrag({pointerId:1,clientX:108}),true);f.update(v=>{v.theme='dark';});const count=f.writes.length;
 assert.equal(c.moveDrag({pointerId:1,clientX:120}),false);assert.equal(c.dragging,false);assert.equal(f.writes.length,count);assert.equal(f.preferences.snapshot().values.theme,'dark');assert.equal(f.preferences.snapshot().values.layout.sidebarWidth,264);
});

test('every original actor/context/endpoint/revision/reference change retires the gesture without a write',async t=>{
 for(const key of ['actorId','effectiveUserId','sessionId','contextRef','contextGeneration','authorityRevision','endpointId','endpointRevision','sessionRevision','epoch','authOwner','authSession','contextOwner','envelope','projectionOwner'])await t.test(key,()=>{
  const f=fixture(),c=f.controller;assert.equal(c.beginDrag('sidebarWidth',{pointerId:1,clientX:10}),true);const value=f.binding[key];f.binding={...f.binding,[key]:typeof value==='string'?id(99):typeof value==='number'?value+1:{}};
  assert.equal(c.moveDrag({pointerId:1,clientX:30}),false);assert.equal(c.dragging,false);assert.equal(f.writes.length,0);assert.equal(f.preferences.snapshot().values.layout.sidebarWidth,256);
 });
});

test('a rebinding generation CAS failure renders current owner geometry without optimistic rollback writes',()=>{
 const f=fixture(),c=f.controller;c.beginDrag('sidebarWidth',{pointerId:1,clientX:10});
 f.updateHook=(value,generation)=>{f.binding={...f.binding,effectiveUserId:id(9),contextRef:id(10),contextGeneration:2,envelope:{}};f.bind();return f.preferences.update(value,generation);};
 assert.equal(c.moveDrag({pointerId:1,clientX:42}),false);assert.equal(c.dragging,false);assert.equal(f.writes.length,0);assert.equal(c.read().sidebarWidth,256);assert.equal(f.views.at(-1).sidebarWidth,256);assert.equal(f.preferences.snapshot().scope.effectiveUserId,id(9));
});

test('failed original owner update leaves actual values and projection unchanged',()=>{
 const f=fixture(),c=f.controller;f.updateHook=()=>({accepted:false});assert.deepEqual(c.key('sidebarWidth','ArrowRight'),{handled:true,accepted:false});assert.equal(c.read().sidebarWidth,256);assert.equal(f.views.at(-1).sidebarWidth,256);assert.equal(f.writes.length,0);
});

test('collapse/restore and reset use original fields and retain unrelated preferences and widths',()=>{
 const f=fixture(),c=f.controller;f.update(v=>{v.theme='dark';v.layout.sidebarWidth=300;v.layout.activityWidth=600;});
 assert.equal(c.setPaneExpanded('activity',false),true);assert.equal(c.read().activityExpanded,false);assert.equal(c.read().separators.activityWidth.enabled,false);assert.equal(c.beginDrag('activityWidth',{pointerId:1,clientX:1}),false);assert.equal(c.setPaneExpanded('activity',true),true);assert.equal(c.read().activityWidth,600);
 c.setPaneExpanded('navigation',false);assert.equal(c.read().navigationExpanded,false);assert.equal(c.read().separators.sidebarWidth.enabled,false);c.setPaneExpanded('navigation',true);assert.equal(c.read().sidebarWidth,300);
 assert.equal(c.resetLayout(),true);assert.deepEqual(f.preferences.snapshot().values.layout,original.defaultShellPreferences().layout);assert.equal(f.preferences.snapshot().values.theme,'dark');assert.equal('maximized' in f.preferences.snapshot().values.layout,false,'Temporary maximization is not a preference field');
});

test('original actor/effective-user/endpoint namespaces restore independently after reload',()=>{
 const f=fixture(),c=f.controller;c.key('sidebarWidth','End');c.setPaneExpanded('activity',false);const scopeA={...f.preferences.snapshot().scope};
 f.binding={...f.binding,effectiveUserId:id(9),endpointId:id(10),contextRef:id(11),contextGeneration:2,envelope:{}};f.bind();assert.equal(c.read().sidebarWidth,256);assert.equal(c.read().activityExpanded,true);c.key('sidebarWidth','Home');
 const reload=original.createShellPreferences({storage:{getItem:key=>f.records.get(key)??null,setItem(){throw Error('Reload is read-only');}}});reload.bind(scopeA);assert.equal(reload.snapshot().values.layout.sidebarWidth,320);assert.equal(reload.snapshot().values.layout.activityExpanded,false);
 for(const row of f.writes){const stored=JSON.parse(row.value);assert.deepEqual(Object.keys(stored).sort(),['producerPin','record']);assert.deepEqual(Object.keys(stored.record.values).sort(),Object.keys(original.defaultShellPreferences()).sort());assert.equal(/password|draft|transcript|authSession|contextRef|authorityRevision/.test(row.value),false);}
});

test('breakpoint and viewport changes cancel active gestures and use original narrow projection',()=>{
 const f=fixture(),c=f.controller;c.beginDrag('activityWidth',{pointerId:1,clientX:100});f.width=390;c.refresh();assert.equal(c.dragging,false);assert.equal(c.read().mode,'single');assert.equal(c.read().activityWidth,358);assert.equal(c.read().separators.activityWidth.enabled,false);assert.equal(c.moveDrag({pointerId:1,clientX:80}),false);assert.equal(c.key('activityWidth','ArrowLeft').accepted,false);assert.equal(f.writes.length,0);
 f.width=1024;c.refresh();assert.equal(c.read().mode,'compact');assert.equal(c.read().sidebarWidth,64);assert.equal(c.read().separators.sidebarWidth.enabled,false);assert.equal(c.read().separators.activityWidth.enabled,true);
 c.beginDrag('activityWidth',{pointerId:2,clientX:100});f.width=1030;assert.equal(c.moveDrag({pointerId:2,clientX:80}),false,'Even same-mode viewport changes retire stale deltas');assert.equal(f.writes.length,0);
});

test('cancel/lost capture, invalid pointer, wrong button and disposal cannot leave a writable drag',()=>{
 const f=fixture(),c=f.controller;assert.equal(c.beginDrag('sidebarWidth',{pointerId:1,clientX:10,button:2}),false);assert.equal(c.beginDrag('other',{pointerId:1,clientX:10}),false);
 c.beginDrag('sidebarWidth',{pointerId:1,clientX:10});assert.equal(c.moveDrag({pointerId:2,clientX:99}),false);assert.equal(c.dragging,true);assert.equal(c.endDrag({pointerId:2}),false);assert.equal(c.endDrag({pointerId:1}),true);assert.equal(c.moveDrag({pointerId:1,clientX:99}),false);
 c.beginDrag('sidebarWidth',{pointerId:1,clientX:10});assert.equal(c.cancel(),true);assert.equal(c.moveDrag({pointerId:1,clientX:99}),false);
 c.beginDrag('sidebarWidth',{pointerId:1,clientX:10});assert.equal(c.moveDrag({pointerId:1,clientX:NaN}),false);assert.equal(c.dragging,false);
 c.beginDrag('sidebarWidth',{pointerId:1,clientX:10});const count=f.views.length;c.dispose();c.dispose();c.refresh();assert.equal(f.views.length,count);assert.equal(c.key('sidebarWidth','End').accepted,false);assert.equal(c.setPaneExpanded('activity',false),false);assert.equal(c.beginDrag('sidebarWidth',{pointerId:1,clientX:10}),false);assert.equal(f.writes.length,0);
});

test('unavailable binding fails closed while unavailable storage keeps valid in-memory layout usable',()=>{
 const missing=fixture();missing.scopeHook=()=>null;assert.equal(missing.controller.read().bindingAvailable,false);assert.equal(missing.controller.key('sidebarWidth','End').accepted,false);assert.equal(missing.controller.setPaneExpanded('activity',false),false);assert.equal(missing.writes.length,0);
 const unavailable=fixture({storageThrows:true});assert.equal(unavailable.controller.key('sidebarWidth','End').accepted,true);assert.equal(unavailable.controller.read().sidebarWidth,320);assert.equal(unavailable.preferences.snapshot().persistence,'unavailable');assert.equal(unavailable.records.size,0);
});


test('a scope change during the final pre-write reread blocks the original owner update',()=>{
 const f=fixture(),c=f.controller;c.beginDrag('sidebarWidth',{pointerId:1,clientX:10});let reads=0;f.scopeHook=()=>{if(++reads===5)f.binding={...f.binding,authorityRevision:2};return f.binding;};
 assert.equal(c.moveDrag({pointerId:1,clientX:30}),false);assert.ok(reads>=5);assert.equal(f.writes.length,0);assert.equal(c.dragging,false);assert.equal(f.preferences.snapshot().values.layout.sidebarWidth,256);
});
