import {personalDailySessionCurrent,personalDailySessionKey,personalDailySessionExpiryDelay} from './personal-session-policy.js';
import {installDailyProcessingJobs} from './processing-jobs.js';
const events=['lifestream-auth','lifestream-user-context','lifestream-effective-subject','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-audience'];
const fields=['principalId','sessionId','effectiveUserId','assistantId','profileId','profileRevision','endpointId','endpointRevision','sessionRevision','contextRef','contextGeneration','authorityRevision','epoch'];
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const integer=value=>Number.isSafeInteger(value)&&value>=0&&value<=2147483647;
const text=(value,max)=>typeof value==='string'&&value.length<=max;
const array=(value,max)=>Array.isArray(value)&&value.length<=max;
const key=scope=>JSON.stringify([...fields.map(name=>scope[name]),scope.relationship,personalDailySessionKey(scope.binding.session)]);
const sameScope=(a,b)=>!!a&&!!b&&a.principalId===b.principalId&&a.assistantId===b.assistantId&&a.relationshipId===b.relationshipId;

// Project only the fields used by this view. The original server validates the
// complete contract, owns reconciliation and retains all inspection authority.
export function projectLearningOutcomes(value,owner){
 const state=value?.state,configuration=state?.configuration,expected={principalId:owner.principalId,assistantId:owner.assistantId,relationshipId:owner.relationship.id};
 if(new TextEncoder().encode(JSON.stringify(value)).byteLength>262144||value?.schemaVersion!=='1.0.0'||state?.recordType!=='experienceState'||state.schemaVersion!=='1.0.0'||!sameScope(state.scope,expected)||!integer(state.revision)||!integer(state.epoch)||typeof configuration?.enabled!=='boolean'||typeof configuration.frozen!=='boolean'||!array(state.items,128)||!array(value.jobs,32)||!array(value.selections,32)||!array(value.lineage,128))throw Error('Learning source unavailable');
 const items=state.items.map(item=>{
  if(!text(item?.id,160)||!['question','prediction','hypothesis','project'].includes(item.kind)||!text(item.statement,1024)||!text(item.nextStep,512)||!['open','deferred','resolved','invalidated'].includes(item.disposition)||!['low','medium','high'].includes(item.uncertainty))throw Error('Learning item unavailable');
  return {id:item.id,kind:item.kind,statement:item.disposition==='invalidated'?'Item no longer retained':item.statement,nextStep:item.disposition==='invalidated'?'':item.nextStep,disposition:item.disposition,uncertainty:item.uncertainty};
 });
 const jobs=value.jobs.map(job=>{
  if(!sameScope(job?.scope,expected)||job.recordType!=='job'||!['queued','running','published','noChange','failed','cancelled','invalidated'].includes(job.state)||!integer(job.attempts)||job.attempts>2)throw Error('Learning job unavailable');
  return {state:job.state};
 });
 const selections=value.selections.map(selection=>{
  if(selection?.recordType!=='selection'||!(selection.selected===null||text(selection.selected,160))||typeof selection.observedOutput!=='boolean')throw Error('Learning choice unavailable');
  const selected=items.find(item=>item.id===selection.selected&&item.disposition!=='invalidated');
  return {selected:selection.selected===null?null:selected?.statement??'Selected item no longer retained',observedOutput:selection.observedOutput};
 });
 return {mode:configuration.enabled?(configuration.frozen?'Frozen':'Enabled'):'Off',items,jobs,selections};
}

// Explicit GET only: mounting never inspects, enables, schedules or generates.
export function installDailyLearningOutcomes({anchor,api,capture,isCurrentOwner,document:doc=globalThis.document,window:win=globalThis.window}){
 let disposed=false,epoch=0,pending=null,viewTimer=null;
 const root=doc.createElement('section'),heading=doc.createElement('h3'),status=doc.createElement('p'),refresh=doc.createElement('button'),results=doc.createElement('div');
 heading.textContent='Learning outcomes';status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.textContent='No learning results loaded.';refresh.type='button';refresh.textContent='View learning outcomes';root.append(heading,status,refresh,results);anchor.append(root);
 const scope=()=>{
  try{
   if(disposed||doc.hidden||!anchor.isConnected||anchor.hidden||anchor.closest('[hidden],[inert]')||doc.documentElement?.dataset.audienceProtected==='true')return null;
   const owner=capture(),relationship=owner?.relationship;
   if(!owner||owner.principalId!==owner.effectiveUserId||!owner.binding||!owner.projection||!personalDailySessionCurrent(owner.binding.session)||!['principalId','sessionId','assistantId','profileId','endpointId','contextRef'].every(name=>uuid(owner[name]))||!['profileRevision','endpointRevision','sessionRevision','contextGeneration','authorityRevision','epoch'].every(name=>integer(owner[name]))||!uuid(relationship?.id)||relationship.userId!==owner.principalId||relationship.status!=='active'||!integer(relationship.revision)||isCurrentOwner(owner)!==true)return null;
   return owner;
  }catch{return null;}
 };
 const invalidate=()=>{epoch++;clearTimeout(viewTimer);viewTimer=null;pending?.controller.abort();pending=null;results.replaceChildren();root.setAttribute('aria-busy','false');refresh.disabled=!scope();status.textContent='Learning results cleared. Refresh to check current results.';};
 const current=ticket=>{
  const next=scope();
  try{return pending===ticket&&ticket.epoch===epoch&&next&&key(next)===ticket.key&&next.projection===ticket.projection&&next.binding.controller===ticket.controllerOwner&&next.binding.session===ticket.sessionOwner&&next.binding.envelope===ticket.envelopeOwner&&isCurrentOwner(ticket.owner)===true;}catch{return false;}
 };
 const paragraph=(parent,value)=>{const p=doc.createElement('p');p.textContent=value;parent.append(p);};
 const list=(title,values,format,empty)=>{
  const h=doc.createElement('h4');h.textContent=title;results.append(h);
  if(!values.length){paragraph(results,empty);return;}
  const ul=doc.createElement('ul');for(const value of values){const li=doc.createElement('li');li.textContent=format(value);ul.append(li);}results.append(ul);
 };
 const load=async()=>{
  if(pending)return false;
  clearTimeout(viewTimer);viewTimer=null;
  const owner=scope();results.replaceChildren();if(!owner){status.textContent='Learning outcomes are unavailable in this current view.';refresh.disabled=true;return false;}
  const ticket={owner,key:key(owner),epoch,projection:owner.projection,controllerOwner:owner.binding.controller,sessionOwner:owner.binding.session,envelopeOwner:owner.binding.envelope,controller:new AbortController()};pending=ticket;root.setAttribute('aria-busy','true');refresh.disabled=true;status.textContent='Loading learning outcomes…';
  const timeout=setTimeout(()=>{if(pending===ticket){invalidate();status.textContent='Learning outcomes could not be loaded. Refresh to try again.';}},6000);
  try{
   const path='/api/admin/v1/assistants/'+owner.assistantId+'/relationships/'+owner.relationship.id+'/experience/v1';
   const value=await api(path,{method:'GET',signal:ticket.controller.signal});
   if(!current(ticket))return false;
   const view=projectLearningOutcomes(value,owner);if(!current(ticket))return false;
   status.textContent='Learning '+view.mode.toLowerCase()+'. Snapshot loaded; refresh to check current results.';
   list('Working items',view.items,item=>item.statement+(item.nextStep?' — '+item.nextStep:'')+' · '+item.disposition+' · '+item.uncertainty+' uncertainty','No learning items are retained.');
   const labels={queued:'Queued',running:'Running',published:'Published',noChange:'Completed with no change',failed:'Failed',cancelled:'Cancelled',invalidated:'Invalidated'};
   list('Background results',view.jobs,job=>labels[job.state],'No background jobs are recorded.');
   list('Recent conversational choices',view.selections,choice=>(choice.selected?'Selected: '+choice.selected:'No item selected')+' · '+(choice.observedOutput?'Completed reply observed':'No completed reply observed'),'No conversational choices are recorded.');
   const delay=personalDailySessionExpiryDelay(owner.binding.session);viewTimer=delay===null?null:setTimeout(invalidate,delay);viewTimer?.unref?.();
   refresh.textContent='Refresh learning outcomes';return true;
  }catch{
   if(current(ticket)){results.replaceChildren();status.textContent='Learning outcomes are unavailable for this account or session.';}
   return false;
  }finally{
   clearTimeout(timeout);
   if(pending===ticket){if(!current(ticket))invalidate();else{pending=null;root.setAttribute('aria-busy','false');refresh.disabled=!scope();}}
  }
 };
 refresh.onclick=load;
 for(const event of events)win.addEventListener(event,invalidate);doc.addEventListener('visibilitychange',invalidate);
 const processing=installDailyProcessingJobs({anchor,api,capture,isCurrentOwner,authentication:win.lifestreamAuth,controller:win.lifestreamUserContext,projection:win.lifestreamShellScope,document:doc,window:win});
 const dispose=()=>{if(disposed)return;disposed=true;processing.dispose();invalidate();for(const event of events)win.removeEventListener(event,invalidate);doc.removeEventListener('visibilitychange',invalidate);win.removeEventListener('pagehide',dispose);root.remove();};
 win.addEventListener('pagehide',dispose);refresh.disabled=!scope();
 return {refresh:load,invalidate,dispose};
}
