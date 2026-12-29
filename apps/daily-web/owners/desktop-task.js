import {admitUnifiedDesktopProducer,unifiedDesktopConsumerPins} from '/daily/owners/unified-desktop-contracts.js';

const pin=unifiedDesktopConsumerPins['desktop-activity'];
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const exact=(v,keys)=>!!v&&typeof v==='object'&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const safeSite=origin=>{
 try{const address=new URL(origin);return origin===address.origin&&(address.protocol==='https:'||
    address.protocol==='http:'&&address.hostname==='127.0.0.1');}catch{return false;}
};
function admit(value,request,owner,state){
 if(!exact(value,['producerPin','result'])||!admitUnifiedDesktopProducer('desktop-activity',value.producerPin))throw Error('Unexpected producer');
 const row=value.result,a=row.activity;
 if(!exact(row,['schemaVersion','operationId','sessionId','assistantId','conversationId','workspaceId','sessionEpoch','ownershipRevision',
    'status','origins','offeredSurfaceIds','activity','reason'])||row.schemaVersion!=='1.0.0'||row.operationId!==request.operationId||
    row.assistantId!==owner.assistantId||row.conversationId!==owner.conversationId||row.sessionId!==state.session.sessionId||
    row.workspaceId!==state.session.workspaceId||row.sessionEpoch!==state.session.sessionEpoch||
    !Number.isSafeInteger(row.ownershipRevision)||row.ownershipRevision<state.session.ownershipRevision||
    !['accepted','completed','unknown','rejected'].includes(row.status)||
    !Array.isArray(row.origins)||row.origins.length>8||!row.origins.every(safeSite)||
    !Array.isArray(row.offeredSurfaceIds)||row.offeredSurfaceIds.length>2||!row.offeredSurfaceIds.every(uuid))throw Error('Changed workspace');
 if(a&&(!uuid(a.taskId)||!row.offeredSurfaceIds.includes(a.surfaceId)||a.sessionEpoch!==row.sessionEpoch||
    !['active','awaitingApproval','paused','ended','recoveryRequired'].includes(a.state)||
    !Number.isInteger(a.stepsRemaining)||a.stepsRemaining<0||a.stepsRemaining>64||!Number.isFinite(Date.parse(a.expiresAt))||
    a.confirmation&&(!uuid(a.confirmation.effectId)||a.confirmation.revision!==a.observation?.revision||
      a.state!=='awaitingApproval'||a.confirmation.method!=='POST'||typeof a.confirmation.label!=='string'||
      a.confirmation.label.length>100||!row.origins.includes(new URL(a.confirmation.url).origin))))throw Error('Unknown task state');
 return row;
}
const key=(scope,state)=>scope&&!state.protected&&state.session&&state.surface&&state.clientInstanceId?
 JSON.stringify([scope.actorId,scope.authenticatedSessionId,scope.contextRef,scope.effectiveUserId,scope.conversationId,scope.assistantId,
  state.generation,state.session.sessionId,state.session.sessionEpoch,state.surface.surfaceId,state.surface.sourceBindingId,state.surface.sourceRevision,state.clientInstanceId]):null;
export function installDesktopTask({model,api,scope,anchor,onReview=()=>{},document:doc=document}){
 const element=(tag,text)=>{const node=doc.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
 const root=element('section');root.className='desktop-task';root.setAttribute('aria-label','Assistant task');
 const notice=element('p'),content=element('div');notice.setAttribute('role','status');
 root.append(content,notice);anchor.append(root);
 let current=null,pending=null,requesting=false,active=null,renderKey=null,closed=false,generation=0,timer,failed=false;
 const visible=()=>!closed&&root.isConnected&&!doc.hidden&&!root.closest('[hidden]')&&scope()?.privateAllowed===true;
 let reviewing=false,reviewExpiry,ready=false;
 const review=value=>{if(reviewing!==value){reviewing=value;onReview(value);}};
 const clear=()=>{clearTimeout(reviewExpiry);review(false);renderKey=null;content.replaceChildren();};
 const retire=()=>{
  generation++;clearTimeout(timer);ready=false;failed=false;active=null;current=null;pending=null;requesting=false;renderKey=null;
  clear();notice.textContent='';content.inert=false;
 };
 function button(title,operation){
  const b=element('button',title);b.type='button';
  b.addEventListener('click',event=>{if(event.isTrusted&&visible()&&b.isConnected)operation();});
  return b;
 }
 function showPending(){
  const original=pending;
  if(renderKey===original)return;
  clear();renderKey=original;
  notice.textContent='The last action is unconfirmed. No action was repeated.';
  content.append(button('Check task result',()=>{
   if(pending===original)return call('resolve',{targetOperationId:original});
  }));
 }
 function paint(row,state){
  if(pending){showPending();return;}
  if(!state.taskReady){clear();return;}
  const a=row.activity;
  const next=JSON.stringify([a?.taskId,a?.state,a?.stepsRemaining,a?.confirmation?.effectId,a?.effect?.status,row.origins,
   row.offeredSurfaceIds,state.session.state,state.connected,!!pending,row.status,row.reason]);
  if(renderKey===next)return;
  clear();renderKey=next;
  if(!row.offeredSurfaceIds.includes(state.surface.surfaceId))return;
  if(row.status==='unknown'||row.status==='accepted'){
   content.append(element('strong','The last action is unconfirmed. No action was repeated.'),
    button('Check task result',()=>call('inspect')));return;
  }
  if(row.reason==='recoveryRequired'||a?.state==='recoveryRequired'){
   content.append(element('strong','Task stopped. The previous result needs review.'));return;
  }
  if(a&&a.state!=='ended'&&['active','awaitingApproval'].includes(a.state)){
   if(a.surfaceId!==state.surface.surfaceId){
    content.append(element('span','The active task is in '+(a.mode==='browser'?'Browser':'Desktop')+'.'));return;
   }
   if(a.confirmation){
    if(state.session.state!=='assistantControlled'||row.ownershipRevision!==state.session.ownershipRevision||
       !state.connected||Date.now()>=Date.parse(a.expiresAt))return;
    const p=a.confirmation;
    const terms={effectId:p.effectId,taskId:a.taskId,expectedRevision:p.revision};
    const approve=button('Approve submission',()=>call('approve',{...terms,humanConfirmed:true}));
    approve.className='task-approve';
    content.append(element('strong','Review this submission'),element('p',p.label+' · '+p.method+' '+p.url),
     element('p','Confirm the current fields in the live page. Taking control cancels this review.'),
     approve,button('Decline',()=>call('deny',terms)));
    review(true);
    reviewExpiry=setTimeout(()=>{
     clear();notice.textContent='This submission review has expired. Check the current task.';
    },Math.max(0,Date.parse(a.expiresAt)-Date.now()));
   }else{
    const label=a.effect?.status==='committed'?'Action confirmed. ':'';
    content.append(element('span',label+'Ask the Assistant in chat. '+a.stepsRemaining+' steps left.'),
     button('End task',()=>call('stop',{taskId:a.taskId})));
   }
   return;
  }
  if(!['observing','paused'].includes(state.session.state)||!state.connected)return;
  const browser=state.surface.kind==='browser';
  if(browser&&!row.origins.length){content.append(element('span','No sites have been approved for this workspace.'));return;}
  const form=element('details'),summary=element('summary',browser?'Start a browser task':'Start an editor task');
  const choices=element('select');choices.setAttribute('aria-label','Approved site');
  if(browser)for(const origin of row.origins){const option=element('option',origin);option.value=origin;choices.append(option);}
  form.append(summary,element('p',browser?'Allow this Assistant to read and interact with one approved site. Review each submission separately.':
   'Allow this Assistant to read, edit and save plain-text notes in this private workspace.'));
  if(browser)form.append(choices);
  form.append(element('p','Limited to 24 steps or five minutes. You can stop or take control at any time.'),
   button('Allow task',()=>call('begin',{surfaceId:state.surface.surfaceId,origin:browser?choices.value:null,humanConfirmed:true})));
  content.append(form);
 }
 async function call(operation,payload={}){
  const state=model.snapshot(),owner=scope(),identity=key(owner,state),ticket=generation;
  if(!visible()||requesting||!identity||identity!==current||state.busy||state.pending||(pending||!state.taskReady)&&operation!=='resolve')return;
  const request={schemaVersion:'1.0.0',sessionId:state.session.sessionId,clientInstanceId:state.clientInstanceId,
   operationId:crypto.randomUUID(),expectedSessionEpoch:state.session.sessionEpoch,expectedOwnershipRevision:state.session.ownershipRevision,
   operation,payload};
  const read=['inspect','resolve'].includes(operation);
  requesting=true;failed=false;
  if(!read){pending=request.operationId;clearTimeout(reviewExpiry);review(false);renderKey=null;content.inert=true;notice.textContent='Checking the current task…';}
  const fresh=()=>ticket===generation&&visible()&&key(scope(),model.snapshot())===identity;
  try{
   const value=await api('/api/runtime/v1/desktop-sessions/'+request.sessionId+'/tasks',{
    method:'POST',body:JSON.stringify({producerPin:pin,request})});
   if(!fresh())return;
   const row=admit(value,request,owner,state);
   if(row.ownershipRevision<model.snapshot().session.ownershipRevision)return;
   if(!['unknown','accepted'].includes(row.status))pending=null;
   active=row;
   notice.textContent=row.reason==='confirmed'?'The original action was confirmed.':
    row.reason==='denied'?'The action was declined.':
    row.reason==='recoveryRequired'?'Check the original task in the account that started it.':
    row.status==='rejected'?'The task changed. Check the current page and try again.':'';
   if(row.ownershipRevision!==model.snapshot().session.ownershipRevision)await model.refresh();
   if(fresh())paint(row,model.snapshot());
  }catch(error){
   if(!fresh())return;
   if(!read&&error?.status>=400&&error.status<500&&![408,425].includes(error.status))pending=null;
   clear();failed=true;
   if(!pending)content.append(button('Check task access',()=>call('inspect')));
   if(pending)content.append(button('Check task result',()=>call('resolve',{targetOperationId:pending})));
   notice.textContent=pending?'The task result is unknown. No action was repeated.':'Task controls are unavailable.';
  }finally{
   if(ticket===generation){requesting=false;content.inert=false;refresh();}
  }
 }
 function refresh(){
  clearTimeout(timer);
  const state=model.snapshot(),next=visible()?key(scope(),state):null;
  if(next!==current){retire();current=next;}
  // A fresh inspection must precede any new review after the host
  // withdraws write access. Keep only the original pending operation so
  // its outcome can still be checked without repeating the action.
  if(next&&ready&&!state.taskReady){
   generation++;requesting=false;active=null;failed=false;content.inert=false;
   clear();notice.textContent='';
  }
  ready=!!next&&state.taskReady;
  // Retire the old approval immediately, including during an inspection
  // whose eventual answer still refers to the previous control owner.
  if(reviewing&&(!state.connected||state.busy||state.pending||state.session?.state!=='assistantControlled'||
    active?.ownershipRevision!==state.session?.ownershipRevision||Date.now()>=Date.parse(active?.activity?.expiresAt)))clear();
  if(!next||failed||requesting||state.busy||state.pending)return;
  // A completed request with a superseded revision cannot repaint the
  // old form. Keep only the read-only check for its original operation.
  if(pending){showPending();return;}
  if(!ready)return;
  if(!active||active.ownershipRevision!==state.session.ownershipRevision){
   timer=setTimeout(()=>call('inspect'),100);
  }else{
   paint(active,state);
   if(!pending&&active.status==='completed'&&state.session.state==='assistantControlled')timer=setTimeout(()=>call('inspect'),500);
  }
 }
 const unsubscribe=model.subscribe(refresh);
 return {refresh,dispose(){closed=true;unsubscribe();retire();root.remove();}};
}
