import assert from 'node:assert/strict';

async function message(page,text){
 await page.locator('#room-message:enabled').fill(text);
 await page.locator('#room-send:enabled').click();
 await page.locator('#room-saved-timeline').getByText('Fixture response: '+text,{exact:true}).waitFor({timeout:20000});
}
// Cold host startup and opening a second window can overlap a new
// account check. Wait before arming network observers. Never unlock,
// choose another chat or repeat a request on behalf of the fixture.
export async function preparePrivateViewer(page,{context,conversationId}){
 await page.bringToFront();
 const admission=await page.waitForFunction(expected=>{
  const controller=window.lifestreamUserContext,state=controller?.readScopeState();
  if(document.hidden||!document.hasFocus()||state?.phase!=='ready'||state.busy||
     document.documentElement.dataset.audienceProtected!=='false'||
     !document.querySelector('#fullscreen-activity:enabled'))return false;
  const current=controller.read()?.context;
  const selected=window.lifestreamShell?.history?.readSelection();
  if(!current||!selected)return false;
  const keys=['actorId','effectiveUserId','authenticatedSessionId','generation','authorityRevision'];
  return keys.every(key=>current[key]===expected.context[key])&&
   selected.conversationId===expected.conversationId?'ready':'changed';
 },{context,conversationId});
 try{
  assert.equal(await admission.jsonValue(),'ready','Viewer requires its original conversation and account');
 }finally{await admission.dispose();}
}

const active=new WeakMap();
async function mount(page,assistantId,type){
 const client=page.waitForResponse(r=>r.url().endsWith('/api/runtime/v1/desktop-clients')&&r.request().method()==='POST');
 const directory=page.waitForResponse(r=>r.url().includes('/api/runtime/v1/desktop-sessions?assistantId='));
 await page.locator('#tab-'+type).click();
 const clientInstanceId=(await (await client).json()).clientInstanceId;
 const {sessions}=await (await directory).json();
 const session=sessions.find(s=>s.assistantId===assistantId&&s.surfaces.some(surface=>surface.kind===type));
 assert.ok(session,'The original conversation must have a usable host.');
 active.set(page,{clientInstanceId,sessionId:session.sessionId,assistantId,type,sessions});
 const attachment=page.waitForResponse(r=>r.url().endsWith('/connect')&&r.request().method()==='POST');
 await page.locator('[data-desktop-action=attach]:visible:enabled').click();
 const response=await attachment;
 return {attached:response.ok(),reason:'Viewer connection status '+response.status()};
}
const task=(page,operation,payload={})=>page.evaluate(async({operation,payload,source})=>{
  const {unifiedDesktopConsumerPins}=await import('/daily/owners/unified-desktop-contracts.js');
  const {clientInstanceId,sessionId,assistantId,type}=source;
  const api=(path,body)=>window.lifestreamAuth.request(path,body,!!body,{
     headers:{'x-lifestream-user-context':window.lifestreamUserContext.read().contextRef}});
  const session=(await api('/api/runtime/v1/desktop-sessions?assistantId='+assistantId)).sessions.find(x=>x.sessionId===sessionId);
  const surface=session.surfaces.find(x=>x.kind===type);
  const request={operationId:crypto.randomUUID(),clientInstanceId,sessionId,operation,schemaVersion:'1.0.0',
   expectedSessionEpoch:session.sessionEpoch,expectedOwnershipRevision:session.ownershipRevision,
   payload:operation==='begin'?{humanConfirmed:true,surfaceId:surface.surfaceId,origin:null,...payload}:payload};
  return (await api('/api/runtime/v1/desktop-sessions/'+sessionId+'/tasks',
    {producerPin:unifiedDesktopConsumerPins['desktop-activity'],request})).result;
 },{operation,payload,source:active.get(page)});
async function displayedDesktop(page,t){
 const geometry=await page.frameLocator('iframe[data-desktop-viewer]').locator('#app').evaluate(root=>{
  const box=node=>{
   const {left,top,width,height}=node.getBoundingClientRect();
   const {overflow,transform,visibility,objectFit,display}=getComputedStyle(node);
   return {name:node.id||node.localName,left,top,width,height,transform,visibility,display,overflow,objectFit};
  };
  const nodes=Array.from(root.querySelectorAll('video,canvas'));
  const shown=nodes.find(node=>node.videoWidth===1024&&node.getBoundingClientRect().width)||
    nodes.find(node=>node.width===1024&&node.getBoundingClientRect().width);
  const parents=[];
  for(let node=shown;node;node=node.parentElement)parents.push(box(node));
  return {root:box(root),input:box(document.querySelector('#viewer-input')),width:innerWidth,height:innerHeight,parents,
   source:nodes.map(box)};
 });
 const {root,parents,width,height}=geometry;
 if(!parents.length||parents.some(r=>r.left>root.left+1||r.top>root.top+1||
   r.left+r.width<root.left+root.width-1||r.top+r.height<root.top+root.height-1)||
    ['left','top','width','height'].some(key=>Math.abs(parents[0][key]-root[key])>1)){
  t.diagnostic(JSON.stringify(geometry));
  assert.fail('The visible stream must fill the input coordinate space without clipping.');
 }
 assert.ok(root.left>=-1&&root.top>=-1&&root.width+root.left<=width+1&&root.height+root.top<=height+1);
 if(geometry.input.width)for(const key of ['left','top','width','height'])
  assert.ok(Math.abs(geometry.input[key]-root[key])<1);
}

const liveView=page=>page.locator('#workspace-view .desktop-viewer[data-media=connected]:visible');
const connected=page=>liveView(page).waitFor({timeout:20000});
const owned=(page,expected=true)=>page.waitForFunction(need=>
  document.querySelector('#workspace-view iframe')?.inert===!need,expected);
const stateIs=(page,state)=>page.locator('#workspace-view [data-desktop-state="'+state+'"]').waitFor({state:'attached'});
const status=page=>page.evaluate(()=>{
 const el=document.querySelector('#workspace-view .desktop-viewer');
 return {media:el?.dataset.media,input:el?.querySelector('iframe')?.inert===false,
  state:el?.dataset.desktopState,message:el?.querySelector('[role=status]')?.textContent,
  description:document.querySelector('#workspace-explanation')?.textContent,
  frames:document.querySelectorAll('[data-desktop-viewer]').length};
});

export {message,active,mount,task,displayedDesktop,connected,owned,stateIs,status};
