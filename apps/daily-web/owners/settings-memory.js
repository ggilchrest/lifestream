// Relationship records, retained memories and persona revisions have
// different owners. This surface selects exactly one of them at a time.
export async function mountMemoryHistory(o){
 const {root,route,scope,element,api,button,show,current}=o;
 const persona=route.name==='adaptations',assistant='/api/admin/v1/assistants/'+scope.assistantId;
 const collection=persona?'adaptations':'memories',base=assistant+'/'+collection;
 const results=element('div'),query=element('input'),label=element('label',persona?'Filter persona proposals':'Find a memory');
 query.type='search';query.maxLength=512;label.append(query);
 let sequence=0,items=[];
 const post=(path,body)=>api(path,{method:'POST',body:JSON.stringify(body)});
 const mutate=async(path,body,success)=>{
  await post(path,body);o.done(success);await refresh();
 };
 const review=async(record,panel,prefix,version)=>{
  const response=await api(prefix+'/history');if(!current()||version!==sequence)return;
  const history=response.history??response.events;
  if(!Array.isArray(history))throw Error('The change history is unavailable.');
  const list=element('ol');panel.replaceChildren(list);
  for(const change of history){
   const text=change.payload?.proposedContent??change.payload?.status??change.status;
   list.append(element('li',['Revision '+change.revision,change.eventType??change.operation,text].filter(Boolean).join(' · ')));
  }
  if(persona)return;
  const last=history.findLast(item=>item.eventType==='correctionProposed');
  if(last&&!history.some(item=>item.eventType==='correctionApplied'&&item.revision>=last.revision))
   panel.append(button('Apply reviewed correction',async()=>{
    if(!current()||version!==sequence)return;
    await mutate(prefix+'/correction',{applyRevision:last.revision,expectedRevision:record.lifecycle.revision},'Correction applied. The original is superseded.');
   }));
 };
 const previewForget=async(record,panel,version)=>{
  if(!scope.relationshipId||record.provenance?.relationshipId!==scope.relationshipId)throw Error('Select this memory’s relationship to review its deletion.');
  const path=assistant+'/relationships/'+scope.relationshipId;
  const value=await api(path);
  if(!current()||version!==sequence||value.relationship.userId!==scope.userContext.context.effectiveUserId)return;
  const payload={action:'forget-derived-information',expectedRevision:value.relationship.revision,
   idempotencyKey:crypto.randomUUID(),targets:[{kind:'memory',id:record.id,revision:record.lifecycle.revision}]};
  const result=await post(path+'/privacy/preview',payload);
  if(!current()||version!==sequence||result.effectsApplied!==false||!result.preview)return;
  const review=element('pre',JSON.stringify(result.preview,null,2));
  panel.replaceChildren(element('h5','Review dependent information and deletion'),review,
   button('Forget this reviewed memory',async()=>{
    if(!current()||version!==sequence||!review.isConnected)return;
    const saved=await post(path+'/privacy',payload);
    o.done(saved.receipt?.status==='completed'?'Forgotten. Backups and external copies are separate.':'Cleanup pending. Review Privacy and recovery.');
    await refresh();
   }));
 };
 function render(){
  const version=++sequence;results.replaceChildren();
  const match=query.value.toLocaleLowerCase().trim();
  const visible=items.filter(row=>(persona?row.dimensionKey:row.content??'').toLocaleLowerCase().includes(match));
  if(!visible.length)results.append(element('p',persona?'No matching persona proposals.':'No matching memories.'));
  for(const row of visible){
   const path=base+'/'+encodeURIComponent(row.id),card=element('article'),controls=element('div'),panel=element('div');
   controls.className='actions';
   const status=persona?row.status:row.lifecycle.status;
   card.append(element('h4',persona?row.dimensionKey:row.content||'Forgotten memory'),
    element('p',persona?row.priorValue+' → '+row.proposedValue+' · '+status:'Revision '+row.lifecycle.revision+' · '+status),
    element('p',persona?'Evidence · '+(row.evidence??[]).join(', '):'Source · '+(row.provenance?.sourceType??row.provenance?.source??'No source label')+
      ' · '+new Date(row.createdAt).toLocaleString()),controls,panel);
   controls.append(button('Review history',()=>review(row,panel,path,version)));
   if(persona){
    const choices=status==='proposed'?[['Approve','active'],['Reject','rejected']]:status==='active'?[['Reverse','reversed']]:[];
    for(const [name,next] of choices)controls.append(button(name,()=>mutate(path+'/decision',{status:next,expectedStatus:status},'Decision saved.')));
   }else if(!row.lifecycle.contentRemoved){
    if(['active','candidate'].includes(status)){
     for(const [name,next] of [...(status==='candidate'?[['Approve','active']]:[]),['Mark conflicted','contradicted'],['Suppress','invalidated']]){
      controls.append(button(name,()=>mutate(path+'/lifecycle',{status:next,expectedRevision:row.lifecycle.revision,
       reason:'Reviewed in Daily'},'Memory state updated.')));
     }
    }
    controls.append(button('Propose correction',()=>{
     const field=element('textarea'),label=element('label','Corrected text');field.maxLength=4000;label.append(field);
     panel.replaceChildren(label,button('Save for review',async()=>{
      if(!field.value.trim()||version!==sequence||!field.isConnected)return;
      await post(path+'/correction',{content:field.value.trim(),expectedRevision:row.lifecycle.revision});
      o.done('Correction proposed. Review it before applying.');await review(row,panel,path,version);
     }));field.focus();
    }));
    if(row.provenance?.relationshipId===scope.relationshipId&&scope.relationshipId)
     controls.append(button('Review forgetting',()=>previewForget(row,panel,version)));
   }
   results.append(card);
  }
 }
 const refresh=async()=>{
  const selected=++sequence,response=await api(base);
  if(!current()||selected!==sequence)return;
  if(response.assistantId!==scope.assistantId||!Array.isArray(response[collection])||
    response[collection].some(row=>row.assistantId!==scope.assistantId||!persona&&row.provenance?.actor&&row.provenance.actor!==scope.userContext.context.effectiveUserId))
   throw Error('Record scope changed. Review the current selection.');
  items=response[collection];render();
 };
 const add=element('details');add.append(element('summary',persona?'Propose a persona change':'Add a memory candidate'));
 const values={};
 for(const [key,name] of persona?[['dimensionKey','Dimension'],['priorValue','Current value'],['proposedValue','Proposed value'],['evidence','Evidence references, separated by commas']]:[['content','Memory text']]){
  const field=element(key==='content'?'textarea':'input'),text=element('label',name);
  if(key.endsWith('Value')){field.type='number';field.step='any';}
  text.append(field);add.append(text);values[key]=field;
 }
 add.append(button('Save for review',async()=>{
  if(Object.values(values).some(input=>!input.value.trim()))return show('Complete each field before saving.',true);
  const body=persona?{dimensionKey:values.dimensionKey.value.trim(),priorValue:Number(values.priorValue.value),
    proposedValue:Number(values.proposedValue.value),evidence:values.evidence.value.split(',').map(s=>s.trim()).filter(Boolean)}:
    {content:values.content.value.trim()};
  await mutate(base,body,'Saved for review.');add.open=false;
  for(const input of Object.values(values))input.value='';
 }));
 query.oninput=render;root.append(label,button('Refresh records',refresh),add,results);
 await refresh();return query;
}
