import {mountProfile,mountRelationshipSetup} from './settings-profile.js';
import {mountMemoryHistory} from './settings-memory.js';

// Resolve only the enumerated first-party modules. An old hash, a query
// string or a response can never name a module, selector or operation.
const modules={
 personalProfile:[()=>import('/control/user-profile.js'),'installUserProfile','#person-key'],
 intake:[()=>import('/control/profile-builder.js'),'installProfileBuilder','#builder-format'],
 records:[()=>import('/control/relationship-admin.js'),'installRelationshipAdministration','#record-search'],
 inspection:[()=>import('/control/relationship-tuning.js'),'installRelationshipTuning','#inspection-input'],
 initiativePolicy:[()=>import('/control/relationship-extensions.js'),'installRelationshipExtensions','[data-path=preset]'],
 learning:[()=>import('/control/experience.js'),'installExperience','[data-enabled]'],
 insights:[()=>import('/control/relationship-insights.js'),'installRelationshipInsights','#relationship-insights-refresh'],
 experiments:[()=>import('/control/relationship-lab.js'),'installRelationshipLab','#lab-prompt'],
 datasets:[()=>import('/control/relationship-readiness.js'),'installRelationshipReadiness','#readiness-refresh'],
 recovery:[()=>import('/control/relationship-recovery.js'),'installRelationshipRecovery','#privacy-action'],
 device:[()=>import('/control/endpoint-configuration.js'),'installEndpointConfiguration','[data-effective-refresh]'],
 sessionDefinition:[()=>import('/control/session-definition.js'),'installSessionDefinition','summary'],
 handoff:[()=>import('/control/session-handoff.js'),'installSessionHandoff','[data-handoff-refresh]'],
 cues:[()=>import('./acknowledgments.js'),'installAcknowledgmentAdministration','input[name=enabled]'],
 memory:[()=>import('./automatic-memory.js'),'installAutomaticMemory','[data-memory-enabled]'],
 notifications:[()=>import('./urgent-attention.js'),'installUrgentAttention','[data-urgent-refresh]'],
 connections:[()=>import('./my-channels.js'),'installMyChannels','[data-mine-refresh]'],
 subscriptions:[()=>import('./channel-subscriptions.js'),'installChannelSubscriptions','[data-subscriber-refresh]'],
 away:[()=>import('./urgent-away.js'),'installUrgentAway','[data-away-refresh]'],
 incidents:[()=>import('./incidents.js'),'installIncidentReview','[data-incidents-refresh]']
};
const actions={
 cues:'Clips are specific to the active voice. A preview does not enable the catalog.',
 inspection:'Review one explicit request. The prompt is temporary and can be cleared at any time.',
 experiments:'The comparison runs separately. Promotion prepares a draft for review.',
 datasets:'Consent applies to the selected records. Building a dataset never starts training.',
 notifications:'These are saved interruption rules. Session listening is controlled separately from Conversation.',
 memory:'Text memory and visual memory use separate choices. Review specific records under Memory and persona changes.',
 connections:'A connected host, assigned account, paired destination and permission to deliver are independent.',
 recovery:'Review the exact records and versions before applying a privacy change.'
};
function link(o,title,action){
 const node=o.button(title,()=>o.actions.open(action));o.root.append(node);return node;
}
async function install(o,name,target=o.root){
 const [load,method,selector]=modules[name],module=await load();
 if(!o.current())return null;
 const anchor=o.element('section');target.append(anchor);
 const scope=()=>{const selected=o.context();if(!selected)throw Error('Settings scope changed.');
  return {assistantId:selected.assistantId,relationshipId:selected.relationship?.relationshipId??null,
   sessionId:o.scope.sessionId,principalId:o.scope.principalId};};
 const options={anchor,api:o.api,context:o.context,show:o.show,scope,identity:()=>o.current()?JSON.stringify(scope()):null,
  embedded:{signal:o.signal,current:o.current},listen:o.listen,kind:'initiative',
  onAdmitted:o.refreshWorkspace,refreshRelationship:o.refreshWorkspace,...(name==='notifications'?o.actions.notifications():{})};
 const owner=await module[method](options);
 o.onDispose(()=>{if(owner?.dispose)owner.dispose();else if(owner?.clear)owner.clear();else owner?.reset?.();});
 if(!o.current())return null;
 if(name==='notifications'){
  // This settings panel does not hold an audio lease.
  for(const node of target.querySelectorAll('[data-urgent-listen],[data-urgent-stop]'))node.hidden=true;
 }
 if(name==='inspection'){
  const input=target.querySelector(selector);
  for(let node=input?.parentElement;node&&node!==target;node=node.parentElement)if(node.tagName==='DETAILS')node.open=true;
 }
 await owner?.refresh?.();
 if(!o.current())return null;
 if(name==='initiativePolicy'&&anchor.querySelectorAll('[data-path]').length!==33)
  throw Error('Initiative fields do not match the active schema. Check the host version.');
 return target.querySelector(selector);
}

async function secondary(o,title,names){
 const group=o.element('details');group.append(o.element('summary',title));o.root.append(group);
 let ready=false;
 o.listen(group,'toggle',async()=>{
  if(!group.open||!o.current()||ready)return;
  ready=true;
  for(const name of names)try{await install(o,name,group);}catch(error){
   if(o.current())group.append(o.element('p',error.status===403?'This action is unavailable for this account.':
     'This host could not load that service. No change was made.'));
  }
 });
}
export async function timedAttention(o){
 const {root,scope,api,element,button}=o;
 if(!scope.relationshipId||scope.userContext.impersonating){
  root.append(element('p','Timed attention requires your own active relationship and current private endpoint.'));return;
 }
 const path='/api/admin/v1/assistants/'+scope.assistantId+'/relationships/'+scope.relationshipId+'/initiative/v1';
 const read=async()=>{
  const status=await api(path,{method:'POST',body:JSON.stringify({schemaVersion:'1.0.0',operation:'inspect'})});
  const current=status.records.find(record=>record.recordType==='configuration'&&record.lifecycle==='active'&&
   record.configurationId===status.activeConfigurationId&&record.assistantId===scope.assistantId&&
   record.userId===scope.userContext.context.effectiveUserId&&record.relationshipId===scope.relationshipId);
  return current?.consentRefs?.length&&current.endpointIds?.includes(scope.endpointRef)&&current.allowedModalities?.length?current:null;
 };
 const configuration=await read();
 if(!configuration){root.append(element('p','Timed attention needs active opt-in, an approved endpoint and an output mode. Review Initiative policy first.'));return;}
 const form=element('fieldset'),review=element('div'),inputs={};
 form.append(element('legend','Temporary settings · active policy revision '+configuration.revision));
 const fields=['initiative','warmth','curiosity','followThrough','persistence'];
 for(const key of [...fields,'minutes']){
  const label=element('label',({initiative:'Initiative',warmth:'Warmth',curiosity:'Curiosity',followThrough:'Follow-through',
   persistence:'Persistence',minutes:'Duration in minutes'})[key]);
  const field=element('input');field.type='number';field.step='1';field.min=key==='minutes'?'6':'0';field.max=key==='minutes'?'480':'11';
  field.value=String(key==='minutes'?30:configuration.dimensions?.[key]??0);
  label.append(field);form.append(label);inputs[key]=field;
 }
 const values=()=>Object.fromEntries(Object.entries(inputs).map(([key,node])=>[key,node.valueAsNumber]));
 o.listen(form,'input',()=>review.replaceChildren());
 form.append(button('Review temporary settings',()=>{
  if(!Object.values(inputs).every(input=>input.value&&input.reportValidity()))return;
  const proposed=values(),endsAt=new Date(Date.now()+proposed.minutes*60000).toISOString();
  const dimensions=Object.fromEntries(fields.map(k=>[k,proposed[k]]));
  const apply=button('Apply until '+new Date(endsAt).toLocaleTimeString(),async()=>{
   if(!apply.isConnected||!o.current()||JSON.stringify(values())!==JSON.stringify(proposed))return;
   const current=await read();
   if(current?.configurationId!==configuration.configurationId||current?.revision!==configuration.revision||
      JSON.stringify(values())!==JSON.stringify(proposed)||!o.current())throw Error('Review the current Initiative settings again.');
   if(!await o.actions.stopOpenings(o.signal)||!o.current()||!apply.isConnected)throw Error('The current output could not be stopped.');
   const result=await api(path,{method:'POST',body:JSON.stringify({schemaVersion:'1.0.0',operation:'temporaryMode',
     mode:'companionship',sessionId:scope.sessionId,idempotencyKey:crypto.randomUUID(),endsAt,dimensions})});
   if(result.operation!=='temporaryMode'||result.activeStateChanged!==true||
    result.relationshipId!==scope.relationshipId||result.delivery!==null)throw Error('Check the current mode before making another change.');
   review.replaceChildren();o.done('Temporary settings confirmed until '+new Date(endsAt).toLocaleTimeString()+'. Output remains off.');
  });
  review.replaceChildren(element('p','Current session only. This stops existing openings. Limits set by the Assistant still apply.'),apply);
 }),review);
 root.append(form);
}
async function diagnostics(o){
 const {scope,api,root,element,button}=o;
 const inspect=element('section');
 const load=async()=>{
  const current=await api('/api/admin/v1/assistants/'+scope.assistantId+'/relationships/'+scope.relationshipId+
   '/initiative/v1',{method:'POST',body:JSON.stringify({schemaVersion:'1.0.0',operation:'inspect'})});
  if(!o.current())return;
  const outcomes=(current.records??[]).filter(r=>r.recordType==='outcome'||r.recordType==='opportunity');
  if(outcomes.some(row=>row.assistantId!==scope.assistantId||row.relationshipId!==scope.relationshipId||
    row.userId!==scope.userContext.context.effectiveUserId))throw Error('The outcome selection changed.');
  inspect.replaceChildren(element('h4','Opening history'));
  if(!outcomes.length)inspect.append(element('p','No openings in this scope.'));
  for(const record of outcomes.slice(-50)){
   const entry=element('article');
   entry.append(element('p',[record.recordType,record.status??record.outcome??record.state,
    record.updatedAt??record.evaluatedAt??record.createdAt].filter(Boolean).join(' · ')));
   if(record.recordType==='opportunity'&&record.opportunityId&&record.status!=='dismissed')
    entry.append(button('Dismiss opening',async()=>{
     await api('/api/admin/v1/assistants/'+scope.assistantId+'/relationships/'+scope.relationshipId+
      '/initiative/v1',{method:'POST',body:JSON.stringify({schemaVersion:'1.0.0',operation:'dismiss',sessionId:scope.sessionId,
       opportunityId:record.opportunityId,idempotencyKey:crypto.randomUUID()})});
     await load();
    }));
   inspect.append(entry);
  }
 };
 const check=button('Check opening history',load);root.append(check,inspect);
 if(o.route.name==='initiative'){
  const control=link(o,'Set temporary attention','initiative');
  root.prepend(control);
  await timedAttention(o);
  return control;
 }
 link(o,'Review processing jobs and retries','memoryJobRetry');
 await secondary(o,'Incident evidence',['incidents']);
 await secondary(o,'Learning sources and changes',['learning']);
 const timings=element('details');timings.append(element('summary','Local interaction timing'));
 timings.append(button('Show recent route timings',()=>{
  const rows=performance.getEntriesByType('resource').filter(entry=>{
   const url=new URL(entry.name);return url.origin===location.origin&&
    ['/api/runtime/v1/messages','/api/runtime/v1/conversations','/api/runtime/v1/tts'].includes(url.pathname);
  }).slice(-20);
  timings.querySelector('ol')?.remove();
  const list=element('ol');
  for(const row of rows)list.append(element('li',new URL(row.name).pathname.split('/').pop()+' · '+Math.round(row.duration)+' ms'));
  if(!rows.length)list.append(element('li','No requests observed in this tab.'));
  timings.append(list);
 }));
 root.append(timings);
 return check;
}
export async function mountAdvancedSettings(o){
 const name=o.route.name;
 if(name==='profile')return mountProfile(o);
 if(name==='relationshipSetup')return mountRelationshipSetup(o);
 if(name==='memoryHistory'||name==='adaptations')return mountMemoryHistory(o);
 if(name==='initiative'||name==='memoryJobRetry')return diagnostics(o);
 if(actions[name])o.root.append(o.element('p',actions[name]));
 if(name==='connections'){
  if(o.scope.userContext.actor.systemAdministrator&&!o.scope.userContext.impersonating)
    await secondary(o,'Account assignments and exact destination grants',['subscriptions']);
  await secondary(o,'While-away alert policy',['away']);
 }
 if(name==='memory')link(o,'Review retention and privacy actions','recovery');
 if(name==='notifications')link(o,'Review connections','connections');
 if(name==='initiativePolicy')link(o,'Quick controls and shared revision review','initiativePolicy');
 return install(o,name);
}
