import {checkedProfile} from './assistant-profile-editor.js';

// A simple name edit retains its existing one-button owner. A change to
// learning or a historical revision must always be reviewed independently.
const topics=['Gardening','Astronomy','Reading','Cooking','Music','Games'];
const managed=d=>!!d&&(d.sensitive!==false||d.activation!=='automatic'||d.minimum>0||d.maximum<0||d.valueType!=='number');
const names=new Set(topics.map(topic=>'attention'+topic));
export function topicDraft(profile,selected,expectedRevision){
 const prior=profile.adaptivePersonaPolicy?.dimensions;
 if(!Array.isArray(prior)||new Set(prior.map(d=>d.key)).size!==prior.length)throw Error('Learning policy cannot be edited safely.');
 const dimensions=prior.filter(d=>!names.has(d.key)||managed(d)||selected.has(d.key));
 for(const key of names)if(selected.has(key)&&!prior.some(d=>d.key===key))dimensions.push({key,valueType:'number',minimum:-1,
  maximum:1,maxDeltaPerDreamingRun:.05,maxDeltaPer30Days:.20,minimumIndependentEvidence:2,sensitive:false,activation:'automatic'});
 const body={expectedRevision};
 for(const key of ['displayName','corePersona','voiceProfile','embodimentProfile','presentationProfile','providerProfile'])body[key]=structuredClone(profile[key]);
 body.adaptivePersonaPolicy={...structuredClone(profile.adaptivePersonaPolicy),dimensions};
 return body;
}
export async function mountProfile(owner){
 const {scope,root,api,current,actions,button,element,show,onDispose,refreshWorkspace}=owner;
 const id=scope.assistantId,base='/api/admin/v1/assistants/'+id;
 const simple=element('div');root.append(simple);
 onDispose(actions.identity(simple,id,owner));
 const area=element('details'),heading=element('summary','Learning topics and revision history'),controls=element('fieldset'),
   history=element('section'),review=element('section');
 area.append(heading,element('p','Changes here require a separate review. Your Assistant keeps using the active profile until you activate a draft.'),controls,history,review);
 root.append(area);
 const post=(path,body)=>api(base+'/'+path,{method:'POST',body:JSON.stringify(body)});
 let ticket=0,selected;
 const changed=()=>{ticket++;selected=null;review.replaceChildren();};
 const renderReview=draft=>{
  changed();const revision=ticket;selected=draft;
  if(!draft?.profileId||draft.assistantId!==id||draft.status!=='draft')throw Error('Refresh the saved profile before reviewing it.');
  const list=draft.adaptivePersonaPolicy?.dimensions?.map(d=>d.key).join(', ')||'No learning topics';
  const definition=element('details');definition.append(element('summary','Review all profile fields'),element('pre',JSON.stringify({
    identity:draft.corePersona,learning:draft.adaptivePersonaPolicy,voice:draft.voiceProfile,
    appearance:draft.embodimentProfile,presentation:draft.presentationProfile,provider:draft.providerProfile},null,2)));
  review.append(element('h4','Inactive revision '+draft.revision+' · '+draft.displayName),element('p',list),definition,
   button('Activate reviewed revision',async()=>{
    if(ticket!==revision||selected!==draft||!current())return;
    const next=await post('activate',{profileId:draft.profileId,expectedActiveRevision:profile.revision});
    if(next.profile?.profileId!==draft.profileId||next.profile.status!=='active')throw Error('Profile activation was not confirmed.');
    changed();owner.done('Profile revision '+draft.revision+' is active.');
    await refreshWorkspace();
   }));
 };
 const snapshot=await api(base);
 const {profile,latest}=checkedProfile(snapshot,id);
 if(profile.revision!==scope.profileRevision)throw Error('The active profile changed. Reopen Assistants.');
 const inputs=new Map();
 controls.append(element('legend','Allowed learning topics · active revision '+profile.revision));
 for(const topic of topics){
  const key='attention'+topic,original=profile.adaptivePersonaPolicy?.dimensions?.find(d=>d.key===key);
  const input=element('input'),label=element('label');input.type='checkbox';input.value=key;input.checked=!!original;
  input.disabled=managed(original);input.dataset.learningTopic=key;inputs.set(key,input);input.onchange=changed;
  label.append(input,document.createTextNode(topic+(input.disabled?' · controlled by advanced policy':'')));controls.append(label);
 }
 const create=button('Preview learning changes',async()=>{
  changed();const version=ticket,chosen=new Set([...inputs].filter(([,node])=>node.checked).map(([key])=>key));
  const body=topicDraft(profile,chosen,latest.revision);
  const before=await post('preview',body);
  if(version!==ticket||!before.previewOnly||before.activeProfile?.profileId!==profile.profileId)return;
  const list=before.draft.adaptivePersonaPolicy.dimensions.filter(d=>names.has(d.key)).map(d=>d.key.slice(9));
  review.replaceChildren(element('p','Proposed topics · '+(list.join(', ')||'None')),
   button('Save inactive learning draft',async()=>{
    if(ticket!==version)return;
    const result=await post('revisions',body);create.disabled=true;
    if(ticket===version)renderReview(result.profile);
   }));
 });
 controls.append(create);
 history.append(element('h4','Saved profile revisions'));
 for(const row of [...snapshot.profiles].sort((a,b)=>b.revision-a.revision)){
  const line=element('div','Revision '+row.revision+' · '+row.displayName+' · '+row.status+' ');
  if(row.status==='draft')line.append(button('Review draft',()=>renderReview(row)));
  if(row.status==='superseded')line.append(button('Prepare rollback draft',async()=>{
   const result=await post('rollback',{profileId:row.profileId,expectedActiveRevision:profile.revision});
   if(result.requiresActivation!==true||result.rollbackOf!==row.profileId)throw Error('Rollback draft could not be verified.');
   renderReview(result.profile);
  }));
  history.append(line);
 }
 show('Identity changes use Save. Learning and rollback changes have a separate review.');
 return simple.querySelector('input');
}

export async function mountRelationshipSetup(owner){
 const {scope,api,root,element,button,done,refreshWorkspace}=owner;
 const base='/api/admin/v1/assistants/'+scope.assistantId+'/relationships';
 const subject=scope.userContext.context.effectiveUserId;
 const post=(suffix,payload)=>api(base+suffix,{method:'POST',body:JSON.stringify(payload)});
 const refresh=async()=>{
  const data=await api(base);
  if(data.assistantId!==scope.assistantId||!Array.isArray(data.relationships)||
    data.relationships.some(r=>r.userId!==subject||r.assistantId!==scope.assistantId)||data.relationships.length>1)
    throw Error('The relationship selection could not be verified.');
  const relationship=data.relationships[0];
  const skip=button('Skip for now',async()=>{if(!relationship)return owner.actions.skipSetup();
    await post('/'+relationship.relationshipId+'/skip',{idempotencyKey:crypto.randomUUID(),expectedRevision:relationship.revision});
    done('Setup skipped. You can continue the conversation.');await refresh();});
  root.replaceChildren(element('p','Setup is optional. Starting or resuming review does not approve any candidate.'));
  if(!relationship){
   root.append(button('Start relationship review',async()=>{await post('',{});done('Relationship started.');await refresh();}),skip);
   return;
  }
  const path='/'+relationship.relationshipId;
  root.append(element('h4','Revision '+relationship.revision+' · '+relationship.status));
  if(relationship.status==='skipped')root.append(button('Resume relationship review',async()=>{
   await post(path+'/resume',{idempotencyKey:crypto.randomUUID(),expectedRevision:relationship.revision});
   done('Review resumed. Existing consent and collection settings are unchanged.');await refresh();
  }));
  else root.append(skip);
  root.append(element('h4','Candidates for review'));
  const pending=relationship.candidates.filter(r=>r.status==='pending');
  if(!pending.length)root.append(element('p','No pending candidates.'));
  for(const item of pending){
   const card=element('article');
   card.append(element('p',item.content),element('p',[item.category,item.evidenceBasis,item.uncertainty,'Revision '+item.revision].filter(Boolean).join(' · ')));
   for(const decision of ['approved','rejected'])card.append(button(decision==='approved'?'Approve candidate':'Reject candidate',async()=>{
    await post(path+'/candidates/'+item.candidateId+'/decision',{decision,expectedRevision:relationship.revision,idempotencyKey:crypto.randomUUID()});
    done('Candidate '+decision+'.');await refresh();
   }));
   root.append(card);
  }
  root.append(button('Return to current workspace',refreshWorkspace));
 };
 await refresh();return root.querySelector('button');
}
