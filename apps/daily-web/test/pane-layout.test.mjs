import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInThisContext} from 'node:vm';
import {Element} from './fixtures/daily-owners.mjs';
import {unifiedDesktopConsumerPins,admitUnifiedDesktopProducer} from '../owners/unified-desktop-contracts.js';
import {installDailyPaneLayout} from '../owners/pane-layout.js';
const shell=readFileSync(new URL('../owners/shell.js',import.meta.url),'utf8');
const original=runInThisContext('(function(unifiedDesktopConsumerPins,admitUnifiedDesktopProducer){'+shell.slice(shell.indexOf('const pin ='),shell.indexOf('// Only a current response')).replaceAll('export ','')+';return {createShellPreferences,shellPaneGeometry,shellPaneResizeWidth,normalizeShellPreferences,defaultShellPreferences};})')(unifiedDesktopConsumerPins,admitUnifiedDesktopProducer);
const id=n=>`${String(n).padStart(8,'0')}-1111-4111-8111-111111111111`;
function fixture(){
 const doc=new Element('document');doc.ownerDocument=doc;doc.body=new Element('body',doc);doc.append(doc.body);doc.getElementById=id=>doc.querySelector('#'+id);
 const layout=new Element('div',doc);layout.className='daily-shell';doc.body.append(layout);const nodes={};
 // Match the native variadic DOMTokenList contract in this local fixture.
 layout.classList.remove=(...names)=>names.forEach(name=>layout.classList.toggle(name,false));
 for(const name of ['navigation','conversation','activity','navigation-resize','activity-resize','show-activity','hide-activity','reset-layout','close-nav','room-message','tab-assistant','back-conversation','open-nav']){const node=new Element('div',doc);node.id=name;node.capture=null;node.setPointerCapture=id=>{node.capture=id;};node.hasPointerCapture=id=>node.capture===id;node.releasePointerCapture=()=>{node.capture=null;};layout.append(node);nodes[name]=node;}
 nodes.conversation.append(nodes['room-message'],nodes['show-activity']);nodes.activity.append(nodes['tab-assistant'],nodes['back-conversation']);nodes['tab-assistant'].setAttribute('data-tab','assistant');nodes['tab-assistant'].setAttribute('aria-selected','true');const select=doc.querySelector.bind(doc);doc.querySelector=selector=>selector==='[data-tab][aria-selected="true"]'?nodes['tab-assistant']:select(selector);
 const win=new EventTarget();win.innerWidth=1440;const records=new Map(),writes=[];const preferences=original.createShellPreferences({storage:{getItem:k=>records.get(k),setItem:(k,v)=>{records.set(k,v);writes.push(v);}}});
 const scope={actorId:id(1),effectiveUserId:id(2),sessionId:id(3),contextRef:id(4),contextGeneration:1,authorityRevision:1,endpointId:id(5),endpointRevision:2,sessionRevision:3,epoch:0,authOwner:{},authSession:{},contextOwner:{},envelope:{},projectionOwner:{}};preferences.bind({actorId:scope.actorId,effectiveUserId:scope.effectiveUserId,endpointRef:scope.endpointId});
 const modes=[],owner=installDailyPaneLayout({preferences,scope:()=>scope,geometry:original.shellPaneGeometry,resizeWidth:original.shellPaneResizeWidth,normalize:original.normalizeShellPreferences,defaults:original.defaultShellPreferences,focusVisible:nodes=>nodes.find(node=>node&&!node.hidden)?.focus(),onModeChange:mode=>modes.push(mode),document:doc,window:win});
 const event=(name,type,fields)=>{const e=new Event(type,{cancelable:true});Object.assign(e,fields);nodes[name].dispatchEvent(e);return e;};
 return {doc,win,nodes,layout,preferences,owner,writes,scope,event,modes};
}
test('mounted separators project and persist original widths using actual keyboard and pointer listeners',t=>{
 const f=fixture();t.after(()=>f.owner.dispose());assert.match(f.layout.style.gridTemplateColumns,/256px 8px/);assert.equal(f.nodes['navigation-resize'].getAttribute('aria-valuenow'),'256');assert.equal(f.event('navigation-resize','keydown',{key:'ArrowRight'}).defaultPrevented,true);assert.equal(f.preferences.snapshot().values.layout.sidebarWidth,272);assert.match(f.layout.style.gridTemplateColumns,/272px 8px/);
 f.event('activity-resize','pointerdown',{pointerId:1,clientX:600,button:0});assert.equal(f.nodes['activity-resize'].capture,1);f.event('activity-resize','pointermove',{pointerId:1,clientX:580});assert.equal(f.preferences.snapshot().values.layout.activityWidth,500);f.event('activity-resize','pointerup',{pointerId:1});assert.equal(f.nodes['activity-resize'].capture,null);
});
test('layout visibility restore and temporary maximization preserve saved widths and unrelated Theme',t=>{
 const f=fixture();t.after(()=>f.owner.dispose());const old=f.preferences.snapshot();old.values.theme='dark';f.preferences.update(old.values,old.generation);f.layout.classList.add('activity-expanded');f.owner.refresh();assert.equal(f.layout.style.gridTemplateColumns,'256px minmax(0,1fr)');assert.equal(f.nodes['activity-resize'].hidden,true);
 assert.equal(f.owner.hideActivity(),true);assert.equal(f.layout.dataset.activityVisible,'false');assert.equal(f.layout.classList.contains('activity-expanded'),false);assert.equal(f.doc.activeElement,f.nodes['show-activity']);assert.equal(f.preferences.snapshot().values.layout.activityWidth,480);assert.equal(f.owner.showActivity(),true);assert.equal(f.layout.dataset.activityVisible,'true');assert.equal(f.owner.toggleNavigation(),true);assert.match(f.layout.style.gridTemplateColumns,/^64px/);assert.equal(f.owner.reset(),true);assert.equal(f.preferences.snapshot().values.theme,'dark');assert.equal(f.preferences.snapshot().values.layout.navigationExpanded,true);
});
test('Theme conflicts, scope events, lost capture and disposal retire pointer writes without replay',t=>{
 const f=fixture();t.after(()=>f.owner.dispose());const start=()=>f.event('navigation-resize','pointerdown',{pointerId:3,clientX:100,button:0});start();const old=f.preferences.snapshot();old.values.theme='light';f.preferences.update(old.values,old.generation);const count=f.writes.length;f.event('navigation-resize','pointermove',{pointerId:3,clientX:120});assert.equal(f.writes.length,count);assert.equal(f.nodes['navigation-resize'].capture,null);assert.equal(f.preferences.snapshot().values.theme,'light');
 start();f.scope.authorityRevision++;f.win.dispatchEvent(new Event('lifestream-user-context'));f.event('navigation-resize','pointermove',{pointerId:3,clientX:130});assert.equal(f.writes.length,count);start();f.event('navigation-resize','lostpointercapture',{});f.event('navigation-resize','pointermove',{pointerId:3,clientX:140});assert.equal(f.writes.length,count);start();f.owner.dispose();assert.equal(f.nodes['navigation-resize'].capture,null);f.event('navigation-resize','keydown',{key:'End'});assert.equal(f.writes.length,count);
});
test('viewport changes use original derived single mode and remove unavailable separator tab stops',t=>{
 const f=fixture();t.after(()=>f.owner.dispose());f.event('navigation-resize','pointerdown',{pointerId:4,clientX:100,button:0});f.win.innerWidth=390;f.win.dispatchEvent(new Event('resize'));assert.equal(f.layout.dataset.paneMode,'single');assert.equal(f.nodes['navigation-resize'].hidden,true);assert.equal(f.nodes['navigation-resize'].tabIndex,-1);assert.equal(f.nodes['activity-resize'].hidden,true);assert.equal(f.nodes['navigation-resize'].capture,null);assert.deepEqual(f.modes,['split','single']);
});

test('restoring hidden Activity clears temporary modes and returns focus to conversation',t=>{
 const f=fixture();t.after(()=>f.owner.dispose());f.layout.classList.add('activity-expanded');f.nodes['tab-assistant'].focus();const old=f.preferences.snapshot();old.values.layout.activityExpanded=false;f.preferences.update(old.values,old.generation);f.owner.refresh();assert.equal(f.layout.classList.contains('activity-expanded'),false);assert.equal(f.layout.classList.contains('show-activity'),false);assert.equal(f.doc.activeElement,f.nodes['room-message']);
});
test('focused separators recover into the visible region and narrow Activity gets focus',t=>{
 const f=fixture();t.after(()=>f.owner.dispose());f.nodes['activity-resize'].focus();f.win.innerWidth=390;f.win.dispatchEvent(new Event('resize'));assert.equal(f.doc.activeElement,f.nodes['room-message']);f.nodes['show-activity'].focus();f.owner.showActivity();assert.equal(f.doc.activeElement,f.nodes['tab-assistant']);f.win.dispatchEvent(new Event('lifestream-auth'));assert.equal(f.layout.classList.contains('show-activity'),false);assert.equal(f.doc.activeElement,f.nodes['room-message']);
});

test('window blur releases pointer capture and cannot replay drag movement',t=>{
 const f=fixture();t.after(()=>f.owner.dispose());f.event('navigation-resize','pointerdown',{pointerId:9,clientX:10,button:0});f.win.dispatchEvent(new Event('blur'));assert.equal(f.nodes['navigation-resize'].capture,null);const writes=f.writes.length;f.event('navigation-resize','pointermove',{pointerId:9,clientX:30});assert.equal(f.writes.length,writes);
});
