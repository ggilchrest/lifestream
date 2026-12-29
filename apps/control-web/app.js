const installations = [];
const headers={'content-type':'application/json'};const syncAuthentication=auth=>{delete headers['x-lifestream-fixture-session'];delete headers['x-lifestream-fixture-principal'];delete headers['x-lifestream-csrf'];if(auth.mode==='fixture'){headers['x-lifestream-fixture-session']='control-ui';headers['x-lifestream-fixture-principal']='human'}else if(auth.session)headers['x-lifestream-csrf']=auth.session.csrfToken;};window.addEventListener('lifestream-auth',event=>syncAuthentication(event.detail));window.lifestreamAuth.ready.then(()=>syncAuthentication(window.lifestreamAuth));let current=null;let selectedProfile=null;let assistantSelectionVersion=0;
const memoryTools=document.createElement('section');memoryTools.className='memory-tools';memoryTools.id='assistant-memory';memoryTools.innerHTML='<div class="section-head"><div><p class="eyebrow">MEMORY</p><h3>Review Assistant memory</h3></div></div><div class="actions"><button id="memory-add" type="button">Add candidate</button><button id="memory-refresh" type="button" class="secondary">Refresh</button></div><div class="form-grid"><label for="memory-search">Search memory<input id="memory-search" placeholder="Words to find"></label><button id="memory-search-button" type="button" class="secondary">Search</button></div><div id="memory-results" class="revisions"><p class="muted">Create an Assistant to manage memory.</p></div>';document.querySelector('.editor').append(memoryTools);
const adaptationTools=document.createElement('section');adaptationTools.className='memory-tools';adaptationTools.id='assistant-adaptations';adaptationTools.innerHTML='<div class="section-head"><div><p class="eyebrow">ADAPTATION REVIEW</p><h3>Review persona proposals</h3></div></div><div class="actions"><button id="adaptation-add" type="button">Propose change</button><button id="adaptation-refresh" type="button" class="secondary">Refresh</button></div><div id="adaptation-results" class="revisions"><p class="muted">Create an Assistant to review proposals.</p></div>';document.querySelector('.editor').append(adaptationTools);
const $=id=>document.getElementById(id);const api=async(path,options={})=>{await window.lifestreamAuth.ready;const requestSession=window.lifestreamAuth.session?.sessionId;const response=await fetch(path,{...options,headers:{...headers,...(options.headers||{})}});const body=await response.json();if(!response.ok){if(response.status===401&&requestSession&&requestSession===window.lifestreamAuth.session?.sessionId)window.lifestreamAuth.expired();throw Object.assign(new Error(body.message||'The request could not be completed.'),{status:response.status});}return body};const esc=value=>String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
function show(message,error=false){window.lifestreamUI?.notify(message,error);$('result').textContent=message;$('result').className=`result${error?' error':''}`}
const previewButton=document.createElement('button');previewButton.id='preview';previewButton.type='button';previewButton.className='secondary';previewButton.textContent='Preview draft';previewButton.disabled=true;document.querySelector('#profile-form .actions').prepend(previewButton);
const attentionTopics=['Gardening','Astronomy','Reading','Cooking','Music','Games'];
const attentionPanel=document.createElement('fieldset');attentionPanel.className='profile-attention';attentionPanel.innerHTML='<legend>Learning topics allowed by this Assistant</legend><p class="muted">Choose which topics the Assistant can learn about. Changes require review before they take effect.</p>'+attentionTopics.map(topic=>`<label class="check"><input type="checkbox" name="attentionTopic" value="attention${topic}"> ${topic}</label>`).join('');$('profile-advanced').append(attentionPanel);
const attentionManaged=d=>d&&(d.sensitive===true||d.activation!=='automatic'||d.minimum>0||d.maximum<0);
function renderAttention(profile){for(const input of attentionPanel.querySelectorAll('input')){const d=profile?.adaptivePersonaPolicy?.dimensions?.find(d=>d.key===input.value);input.checked=!!d;input.disabled=!profile||attentionManaged(d);input.title=attentionManaged(d)?'This existing advanced policy is preserved; it cannot be broadened here.':'';}}
function attentionPolicy(data){const prior=selectedProfile?.adaptivePersonaPolicy?.dimensions??[],selected=new Set(data.getAll('attentionTopic')),keys=new Set(attentionTopics.map(t=>'attention'+t));return {dimensions:[...prior.filter(d=>!keys.has(d.key)||attentionManaged(d)||selected.has(d.key)),...attentionTopics.map(t=>'attention'+t).filter(key=>selected.has(key)&&!prior.some(d=>d.key===key)).map(key=>({key,valueType:'number',minimum:-1,maximum:1,maxDeltaPerDreamingRun:.05,maxDeltaPer30Days:.20,minimumIndependentEvidence:2,sensitive:false,activation:'automatic'}))]};}
const assistantNames=new Map();
let listingGeneration=0;
function mayDisplayProfiles(){return document.documentElement.dataset.audienceProtected!=='true';}
async function renderAssistantList(){
 if(window.lifestreamAuth.mode!=='local-password'||!window.lifestreamAuth.session||!mayDisplayProfiles())return;
 const {principalId:principal,sessionId}=window.lifestreamAuth.session,generation=++listingGeneration;
 try{
  const listed=await api('/api/admin/v1/assistants');
  if(generation!==listingGeneration||sessionId!==window.lifestreamAuth.session?.sessionId||!mayDisplayProfiles())return;
  const list=$('assistant-list');list.replaceChildren();assistantNames.clear();for(const item of listed.assistants){const button=document.createElement('button');button.type='button';button.className='assistant-item'+(item.assistantId===current?.assistantId?' selected':'');const profile=item.profiles.find(p=>p.status==='active')||item.profiles.at(-1);button.textContent=profile?.displayName||'Assistant';assistantNames.set(item.assistantId,button.textContent);button.onclick=async()=>{const ticket=++assistantSelectionVersion;current=null;selectedProfile=null;relationship=null;render();for(const element of document.querySelectorAll('.memory-tools .revisions'))element.replaceChildren();try{const selected=await api(`/api/admin/v1/assistants/${item.assistantId}`);if(ticket!==assistantSelectionVersion||window.lifestreamAuth.session?.principalId!==principal)return;current=selected;relationship=null;for(const element of document.querySelectorAll('.memory-tools .revisions'))element.replaceChildren();render();await refreshMemory();await refreshAdaptations();}catch(error){show(error.message,true)}};list.append(button);}
  return listed.assistants;
 }catch(error){if(generation===listingGeneration&&mayDisplayProfiles())show(error.message,true);}
}
function render(){
 $('save').disabled=!current;
 $('activate').hidden=!current||current.profiles.at(-1)?.status!=='draft';
 $('profile-history').hidden=!current;
 for(const id of ['relationship-create','relationship-refresh','relationship-skip'])if($(id))$(id).disabled=!current;window.dispatchEvent(new CustomEvent('lifestream-assistant'));renderAssistantList();const list=$('assistant-list');if(!current){$('relationship-create').hidden=false;$('relationship-skip').hidden=true;renderAttention(null);list.innerHTML='<p class="muted">No Assistants selected.</p>';previewButton.disabled=true;for(const id of ['display-name','identity','voice','presentation'])$(id).value='';for(const id of ['activate','export'])$(id).disabled=true;$('editor-title').textContent='Create or select an Assistant';$('editor-status').textContent='Draft';$('editor-status').className='status draft';$('revisions').replaceChildren();$('result').textContent='';return}list.innerHTML=`<button class="assistant-item selected" type="button"><strong>${esc(current.profiles.find(p=>p.status==='active')?.displayName||current.profiles[0]?.displayName||'Example Assistant')}</strong><span>${current.profiles.length} revision${current.profiles.length===1?'':'s'}</span></button>`;try{const session=window.lifestreamAuth.session;if(session)sessionStorage.setItem('lifestream.control.selection',JSON.stringify([session.principalId,current.assistantId]));}catch{}
 const active=current.activeProfile;selectedProfile=current.profiles[current.profiles.length-1];renderAttention(selectedProfile);$('editor-title').textContent=active?.displayName||selectedProfile?.displayName||'Assistant profile';$('editor-status').textContent=selectedProfile?.status||'Draft';$('editor-status').className=`status ${selectedProfile?.status||'draft'}`;$('display-name').value=selectedProfile?.displayName||'';$('identity').value=selectedProfile?.corePersona?.identityStatement||'';$('voice').value=selectedProfile?.voiceProfile||'';$('presentation').value=selectedProfile?.presentationProfile||'';$('activate').disabled=!selectedProfile||selectedProfile.status!=='draft';previewButton.disabled=false;$('export').disabled=false;$('revisions').innerHTML=current.profiles.map(p=>`<div class="revision ${p.profileId===selectedProfile?.profileId?'current':''}"><div><strong>Revision ${p.revision}</strong><span>${p.status}</span></div><small>${new Date(p.createdAt).toLocaleString()}</small></div>`).join('')}
async function refreshMemory(){if(!current){$('memory-results').innerHTML='<p class="muted">Create an Assistant first.</p>';return}try{const ticket=assistantSelectionVersion;const body=await api(`/api/admin/v1/assistants/${current.assistantId}/memories`);if(ticket!==assistantSelectionVersion)return;$('memory-results').innerHTML=body.memories.length?body.memories.map(m=>`<div class="revision"><div><strong>${esc(m.content)}</strong><span>${esc(m.lifecycle.status)}</span></div><small>${esc(m.provenance.actor||'unknown')} · ${new Date(m.createdAt).toLocaleString()}</small><div class="actions">${m.lifecycle.status==='candidate'?'<button type="button" data-memory-id="'+esc(m.id)+'" data-memory-revision="'+esc(m.lifecycle.revision)+'">Approve</button>':''}<button type="button" class="quiet" data-memory-correction-id="${esc(m.id)}">Suggest correction</button><button type="button" class="quiet" data-memory-history-id="${esc(m.id)}" data-memory-current-revision="${esc(m.lifecycle.revision)}">Review history</button>${m.content&&m.provenance.relationshipId?`<button type="button" class="quiet" data-memory-forget-id="${esc(m.id)}" data-memory-relationship="${esc(m.provenance.relationshipId)}" data-memory-revision="${esc(m.lifecycle.revision)}">Forget memory</button>`:''}${["active","candidate"].includes(m.lifecycle.status)?`<button type="button" class="quiet" data-memory-id="${esc(m.id)}" data-memory-revision="${esc(m.lifecycle.revision)}" data-memory-status="contradicted">Mark conflicted</button><button type="button" class="quiet" data-memory-id="${esc(m.id)}" data-memory-revision="${esc(m.lifecycle.revision)}" data-memory-status="invalidated">Suppress</button>`:""}</div></div>`).join(''):'<p class="muted">No memories yet.</p>'}catch(error){show(error.message,true)}}
async function refreshAdaptations(){if(!current){$('adaptation-results').innerHTML='<p class="muted">Create an Assistant first.</p>';return}try{const ticket=assistantSelectionVersion;const body=await api(`/api/admin/v1/assistants/${current.assistantId}/adaptations`);if(ticket!==assistantSelectionVersion)return;$('adaptation-results').innerHTML=body.adaptations.length?body.adaptations.map(a=>`<div class="revision"><div><strong>${esc(a.dimensionKey)}: ${a.priorValue} → ${a.proposedValue}</strong><span>${esc(a.status)}</span></div><small>${esc((a.evidence||[]).join(', '))}</small>${a.status==='active'?'<div class="actions"><button type="button" data-adaptation-id="'+esc(a.id)+'" data-adaptation-status="reversed">Reverse adaptation</button></div>':a.status==='proposed'?'<div class="actions"><button type="button" data-adaptation-id="'+esc(a.id)+'" data-adaptation-status="active">Approve</button><button type="button" class="quiet" data-adaptation-id="'+esc(a.id)+'" data-adaptation-status="rejected">Reject</button></div>':''}</div>`).join(''):'<p class="muted">No proposals yet.</p>'}catch(error){show(error.message,true)}}
$('memory-refresh').addEventListener('click',refreshMemory);$('memory-add').addEventListener('click',async()=>{if(!current)return;const content=window.prompt('Candidate memory');if(!content?.trim())return;try{await api(`/api/admin/v1/assistants/${current.assistantId}/memories`,{method:'POST',body:JSON.stringify({content})});await refreshMemory();show('Candidate memory added for review.')}catch(error){show(error.message,true)}});$('memory-search-button').addEventListener('click',async()=>{if(!current)return;try{const query=$('memory-search').value;const body=await api(`/api/admin/v1/assistants/${current.assistantId}/memories/search`,{method:'POST',body:JSON.stringify({query})});$('memory-results').innerHTML=body.memories.length?body.memories.map(m=>`<div class="revision"><div><strong>${esc(m.content)}</strong><span>${esc(m.lifecycle.status)}</span></div></div>`).join(''):'<p class="muted">No matches.</p>'}catch(error){show(error.message,true)}});
$('adaptation-results').addEventListener('click',async event=>{const button=event.target.closest('[data-adaptation-id]');if(!button||!current)return;try{await api(`/api/admin/v1/assistants/${current.assistantId}/adaptations/${button.dataset.adaptationId}/decision`,{method:'POST',body:JSON.stringify({status:button.dataset.adaptationStatus,expectedStatus:button.dataset.adaptationStatus==='reversed'?'active':'proposed'})});await refreshAdaptations();show(`Adaptation ${button.dataset.adaptationStatus==='active'?'approved':button.dataset.adaptationStatus==='reversed'?'reversed':'rejected'}.`)}catch(error){show(error.message,true)}});
$('memory-results').addEventListener('click',async event=>{const button=event.target.closest('[data-memory-id]');if(!button||!current)return;try{await api(`/api/admin/v1/assistants/${current.assistantId}/memories/${button.dataset.memoryId}/lifecycle`,{method:'POST',body:JSON.stringify({status:button.dataset.memoryStatus||'active',expectedRevision:Number(button.dataset.memoryRevision),reason:'Human reviewed in control panel'})});await refreshMemory();show(button.dataset.memoryStatus==='contradicted'?'Memory marked conflicted.':button.dataset.memoryStatus==='invalidated'?'Memory suppressed; history retained.':'Candidate memory approved.')}catch(error){show(error.message,true)}});
$('memory-results').addEventListener('click',async event=>{const button=event.target.closest('[data-memory-correction-id]');if(!button||!current)return;const content=window.prompt('Proposed correction');if(!content?.trim())return;try{await api(`/api/admin/v1/assistants/${current.assistantId}/memories/${button.dataset.memoryCorrectionId}/correction`,{method:'POST',body:JSON.stringify({content})});await refreshMemory();show('Correction proposed for review; original memory was unchanged.')}catch(error){show(error.message,true)}});
async function refresh(){try{const health=await fetch('/health/ready');$('health').innerHTML=`<i></i> ${health.ok?'Ready':'Degraded'}`;$('health').className=`health ${health.ok?'ready':'degraded'}`;if(current){const ticket=assistantSelectionVersion;const selected=await api(`/api/admin/v1/assistants/${current.assistantId}`);if(ticket!==assistantSelectionVersion)return;current=selected;render();refreshMemory();refreshAdaptations()}}catch(error){$('health').textContent='Unavailable';show(error.message,true)}}
$('adaptation-refresh').addEventListener('click',refreshAdaptations);$('adaptation-add').addEventListener('click',async()=>{if(!current)return;const dimensionKey=window.prompt('Dimension key','warmth');const priorValue=Number(window.prompt('Current value','0.5'));const proposedValue=Number(window.prompt('Proposed value','0.55'));const evidence=window.prompt('Evidence references, comma separated','interaction-1, memory-1')?.split(',').map(value=>value.trim()).filter(Boolean);if(!dimensionKey||!Number.isFinite(priorValue)||!Number.isFinite(proposedValue)||!evidence?.length)return;try{await api(`/api/admin/v1/assistants/${current.assistantId}/adaptations`,{method:'POST',body:JSON.stringify({dimensionKey,priorValue,proposedValue,evidence})});await refreshAdaptations();show('Adaptation proposal added for review.')}catch(error){show(error.message,true)}});
const creator=$('new-assistant-dialog'),creationForm=$('new-assistant-form'),createError=$('assistant-create-error');
const mayCreate=()=>window.lifestreamAuth.mode==='fixture'||!!window.lifestreamAuth.session?.owner;
function updateCreationAccess(){
 $('new-assistant').hidden=!mayCreate();
 if(creator.open)creator.close();
}
window.addEventListener('lifestream-auth',updateCreationAccess);
window.lifestreamAuth.ready.then(updateCreationAccess);
$('new-assistant').addEventListener('click',()=>{
 if(!mayCreate()||creationForm.inert)return;
 createError.hidden=true;
 creator.showModal();
});
$('assistant-cancel').onclick=()=>creator.close();
creator.oncancel=event=>{if(creationForm.inert)event.preventDefault();};
creator.onclose=()=>{creationForm.reset();createError.textContent='';};
creationForm.onsubmit=async event=>{
 event.preventDefault();
 if(creationForm.inert||!creator.open||!mayCreate())return;
 const displayName=$('assistant-name').value.trim(),identityStatement=$('assistant-description').value.trim();
 const fail=message=>{createError.textContent=message;createError.hidden=false;};
 if(!displayName){fail('Enter a name.');$('assistant-name').focus();return;}
 const session=window.lifestreamAuth.session?.sessionId,ticket=++assistantSelectionVersion;
 const owns=()=>creator.open&&session===window.lifestreamAuth.session?.sessionId&&ticket===assistantSelectionVersion&&mayCreate();
 const body=identityStatement?{displayName,corePersona:{identityStatement}}:{displayName};
 creationForm.inert=true;
 let created;
 try{
  created=await api('/api/admin/v1/assistants',{method:'POST',body:JSON.stringify(body)});
  if(!owns())return;
  const path='/api/admin/v1/assistants/'+created.assistantId;
  if(created.profile?.assistantId!==created.assistantId||created.profile.status!=='draft'||created.profile.displayName!==displayName)throw Error('Unexpected Assistant');
  await api(path+'/activate',{method:'POST',body:JSON.stringify({profileId:created.profile.profileId,expectedActiveRevision:null})});
  if(!owns())return;
  const selected=await api(path);
  if(!owns())return;
  if(selected.activeProfile?.profileId!==created.profile.profileId)throw Error('Assistant changed');
  creator.close();current=selected;relationship=null;
  for(const list of document.querySelectorAll('.memory-tools .revisions'))list.replaceChildren();
  render();window.lifestreamUI?.navigate('profile');show('Assistant created.');
 }catch(error){
  if(!owns())return;
  if(!created&&error.status&&error.status<500){fail(error.message);return;}
  // A lost reply may have left a saved Assistant. Do not replay creation.
  creator.close();await renderAssistantList();
  if(session===window.lifestreamAuth.session?.sessionId&&ticket===assistantSelectionVersion)show('Could not confirm setup. Check the Assistant list before trying again.',true);
 }finally{creationForm.inert=false;}
};
function profileChanges() {
 const data=new FormData($('profile-form')), profile=selectedProfile;
 const displayName=data.get('displayName').trim();
 const corePersona={...profile.corePersona,identityStatement:data.get('identityStatement').trim()};
 if(corePersona.canonicalName===profile.displayName)corePersona.canonicalName=displayName;
 return {displayName,corePersona,adaptivePersonaPolicy:attentionPolicy(data),voiceProfile:data.get('voiceProfile')||null,
   presentationProfile:data.get('presentationProfile')||null,embodimentProfile:profile.embodimentProfile,
   providerProfile:profile.providerProfile,expectedRevision:profile.revision};
}
$('profile-form').addEventListener('input',()=>{$('activate').hidden=true;});
previewButton.addEventListener('click',async()=>{
 if(!current||!selectedProfile)return;
 const ticket=assistantSelectionVersion;
 try{
  const body=await api('/api/admin/v1/assistants/'+current.assistantId+'/preview',{method:'POST',body:JSON.stringify(profileChanges())});
  if(ticket===assistantSelectionVersion)show((body.previewOnly?'Preview only':'Preview')+' — changed: '+(body.changedFields.join(', ')||'none')+'. Nothing was activated or saved.');
 }catch(error){if(ticket===assistantSelectionVersion)show(error.message,true);}
});
// Save ordinary identity edits in one action. Never silently apply an existing
// draft, a rollback or a change in learning or provider permissions.
async function submitProfile(applyOnly){
 const form=$('profile-form');
 if(form.inert||!current||!selectedProfile)return;
 const body=profileChanges(), selected=selectedProfile, active=current.activeProfile;
 const ticket=assistantSelectionVersion,session=window.lifestreamAuth.session?.sessionId,id=current.assistantId;
 const owns=()=>ticket===assistantSelectionVersion&&session===window.lifestreamAuth.session?.sessionId&&current?.assistantId===id&&selected===selectedProfile;
 const path='/api/admin/v1/assistants/'+id;
 const review=selected.profileId!==active?.profileId||
  ['adaptivePersonaPolicy','voiceProfile','presentationProfile','providerProfile','embodimentProfile'].some(key=>JSON.stringify(body[key])!==JSON.stringify(selected[key]));
 let saved=null;
 form.inert=true;
 try{
  if(!applyOnly){
   const response=await api(path+'/revisions',{method:'POST',body:JSON.stringify(body)});
   if(!owns())return;
   saved=response.profile;
   if(saved.assistantId!==id||saved.status!=='draft'||saved.revision!==selected.revision+1)throw Error('Could not verify this profile. Reopen the Assistant to check your changes.');
  }
  const next=saved||selected,apply=applyOnly||!review;
  if(apply)await api(path+'/activate',{method:'POST',body:JSON.stringify({profileId:next.profileId,expectedActiveRevision:active?.revision??null})});
  if(!owns())return;
  const updated=await api(path);
  if(!owns())return;
  if(apply&&updated.activeProfile?.profileId!==next.profileId||updated.profiles.at(-1)?.profileId!==next.profileId)throw Error('The profile changed elsewhere. Reopen the Assistant to check your changes.');
  current=updated;render();
  if(!apply){$('profile-advanced').open=true;show('Revision '+next.revision+' saved. Review the settings, then choose Apply changes.');}
  else show(applyOnly?'Revision '+next.revision+' is now active.':'Assistant saved.');
 }catch(error){
  if(owns())show(saved?'Could not confirm the update. Reopen the Assistant to check the saved changes.':error.message,true);
 }finally{form.inert=false;}
}
$('profile-form').addEventListener('submit',event=>{event.preventDefault();void submitProfile(false);});
$('activate').addEventListener('click',()=>{if(!$('activate').hidden)void submitProfile(true);});
refresh();
installations.push(import('./profile-import.js').then(({installProfileTransfer})=>installProfileTransfer({
 api,show,selection:()=>({assistant:current,profile:selectedProfile,version:assistantSelectionVersion}),
 updated:assistant=>{current=assistant;render();$('profile-advanced').open=true;}
})).catch(()=>show('File review is unavailable. Reload to retry.',true)));
const rollbackPanel=document.createElement('section');rollbackPanel.className='revision-area';rollbackPanel.id='profile-rollback';rollbackPanel.innerHTML='<div class="section-head"><div><p class="eyebrow">ROLLBACK</p><h3>Prepare a historical revision</h3></div></div><p class="muted">Review an earlier version before restoring it.</p><div id="rollback-results" class="revisions"><p class="muted">No superseded revisions.</p></div>';$('profile-history').append(rollbackPanel);const refreshRollback=()=>{const results=document.querySelector('#rollback-results');if(!results||!current)return;const historical=current.profiles.filter(profile=>profile.status==='superseded');results.innerHTML=historical.length?historical.map(profile=>`<div class="revision"><div><strong>Revision ${profile.revision}</strong><span>Superseded</span></div><button type="button" class="quiet" data-rollback-id="${profile.profileId}">Prepare rollback</button></div>`).join(''):'<p class="muted">No superseded revisions.</p>'};
new MutationObserver(refreshRollback).observe(document.querySelector('#revisions'),{childList:true});refreshRollback();
const relationshipTools=document.createElement('section');relationshipTools.className='memory-tools';relationshipTools.id='relationship-overview';relationshipTools.innerHTML='<div class="section-head"><div><p class="eyebrow">PEOPLE &amp; CONTEXT</p><h3>Assistant Relationships</h3></div></div><p class="muted">Review scoped relationship candidates before they affect ordinary replies.</p><div class="actions"><button id="relationship-create" type="button">Start relationship review</button><button id="relationship-refresh" type="button" class="secondary">Refresh</button><button id="relationship-skip" type="button" class="quiet">Skip setup</button></div><div id="relationship-results" class="revisions"><p class="muted">Create an Assistant first.</p></div>';document.querySelector('.editor').append(relationshipTools);
let relationship=null,relationshipLoadVersion=0;const refreshRelationships=async()=>{if(!current)return;const ticket=++relationshipLoadVersion,assistantId=current.assistantId;try{const body=await api(`/api/admin/v1/assistants/${current.assistantId}/relationships`);if(current?.assistantId!==assistantId||ticket!==relationshipLoadVersion)return;relationship=body.relationships.find(item=>item.relationshipId===relationship?.relationshipId)||body.relationships[0]||null;$('relationship-create').hidden=!!relationship;$('relationship-skip').hidden=!relationship;window.dispatchEvent(new CustomEvent('lifestream-relationship'));if(!relationship){$('relationship-results').innerHTML='<p class="muted">No relationship review yet.</p>';return}$('relationship-results').innerHTML=`<div class="revision"><div><strong>Your relationship</strong><span>${esc(relationship.status)} · revision ${relationship.revision}</span></div><button type="button" class="quiet" id="relationship-add-candidate">Suggest a memory</button></div>${relationship.candidates.map(candidate=>`<div class="revision relationship-candidate"><div class="relationship-candidate-main"><strong>${esc(candidate.content)}</strong><div class="relationship-fields"><span><b>Status</b>${esc(candidate.status)}</span><span><b>Uncertainty</b>${esc(candidate.uncertainty)}</span><span><b>Source</b>${esc(candidate.source)}</span><span><b>Source Family</b>${esc(candidate.sourceFamily)}</span></div></div>${candidate.status==='pending'?`<div class="actions"><button type="button" data-candidate-id="${esc(candidate.candidateId)}" data-decision="approved">Approve</button><button type="button" class="quiet" data-candidate-id="${esc(candidate.candidateId)}" data-decision="rejected">Reject</button></div>`:''}</div>`).join('')||'<p class="muted">No candidates yet.</p>'}`;$('relationship-add-candidate').onclick=async()=>{const content=window.prompt('Candidate context');if(content?.trim()){await api(`/api/admin/v1/assistants/${current.assistantId}/relationships/${relationship.relationshipId}/candidates`,{method:'POST',body:JSON.stringify({content,source:'synthetic-note',sourceFamily:'fixture',uncertainty:'medium',expectedRevision:relationship.revision,idempotencyKey:crypto.randomUUID()})});await refreshRelationships();show('Candidate added for review.')}}}catch(error){show(error.message,true)}};
$('relationship-create').onclick=async()=>{if(current){const body=await api(`/api/admin/v1/assistants/${current.assistantId}/relationships`,{method:'POST',body:JSON.stringify({})});relationship=body.relationship;await refreshRelationships();show('Relationship review started.')}};$('relationship-refresh').onclick=refreshRelationships;$('relationship-skip').onclick=async()=>{if(relationship){await api(`/api/admin/v1/assistants/${current.assistantId}/relationships/${relationship.relationshipId}/skip`,{method:'POST',body:JSON.stringify({expectedRevision:relationship.revision,idempotencyKey:crypto.randomUUID()})});await refreshRelationships();show('Setup skipped. You can still chat.')}};$('relationship-results').onclick=async event=>{const button=event.target.closest('[data-candidate-id]');if(button&&relationship){await api(`/api/admin/v1/assistants/${current.assistantId}/relationships/${relationship.relationshipId}/candidates/${button.dataset.candidateId}/decision`,{method:'POST',body:JSON.stringify({decision:button.dataset.decision,expectedRevision:relationship.revision,idempotencyKey:crypto.randomUUID()})});await refreshRelationships();show(`Candidate ${button.dataset.decision}.`)}};
const relationshipConfigTools=document.createElement('section');relationshipConfigTools.className='memory-tools relationship-config-tools';document.querySelector('.editor').append(relationshipConfigTools);
const relationshipInsights=document.createElement('section');relationshipInsights.className='memory-tools relationship-insights';document.querySelector('.editor').append(relationshipInsights);
installations.push(import('./relationship-insights.js').then(({installRelationshipInsights})=>installRelationshipInsights({anchor:relationshipInsights,api,context:()=>current?{assistantId:current.assistantId,relationship}:null,show})).catch(error=>show(error.message,true)));
const relationshipLab=document.createElement('section');relationshipLab.className='memory-tools relationship-lab';document.querySelector('.editor').append(relationshipLab);
installations.push(import('./relationship-lab.js').then(({installRelationshipLab})=>installRelationshipLab({anchor:relationshipLab,api,context:()=>current?{assistantId:current.assistantId,relationship}:null,show})).catch(error=>show(error.message,true)));

// Clear subject-scoped state on sign-out/account change before any new view is shown.
let administrationSession=null,initialSelection=null;
async function selectInitialAssistant(){
 const selection=initialSelection,auth=window.lifestreamAuth;
 if(!selection||current||!mayDisplayProfiles())return;
 const {principalId,sessionId,ticket}=selection;
 const active=()=>selection===initialSelection&&sessionId===auth.session?.sessionId&&
   principalId===auth.session?.principalId&&ticket===assistantSelectionVersion&&!current&&mayDisplayProfiles();
 if(!active())return;
 const choices=await renderAssistantList();
 if(!active()||!choices)return;
 if(!choices.length){initialSelection=null;return;}
 let initial=choices[0];
 try{
  const [actor,id]=JSON.parse(sessionStorage.getItem('lifestream.control.selection')||'[]');
  if(actor===principalId)initial=choices.find(a=>a.assistantId===id)??initial;
 }catch{}
 try{
  const generation=listingGeneration;
  const selected=await api(`/api/admin/v1/assistants/${initial.assistantId}`);
  if(!active()||generation!==listingGeneration)return;
  initialSelection=null;current=selected;render();
 }catch(error){if(active())show(error.message,true);}
}
function syncAdministration(auth){
 if(auth.mode!=='local-password')return;
 const sessionId=auth.session?.sessionId??null;
 if(sessionId===administrationSession)return;
 administrationSession=sessionId;
 assistantNames.clear();listingGeneration++;
 const ticket=++assistantSelectionVersion;
 current=null;selectedProfile=null;relationship=null;initialSelection=null;
 render();
 for(const element of document.querySelectorAll('.memory-tools .revisions'))element.replaceChildren();
 if(sessionId){
  initialSelection={sessionId,principalId:auth.session.principalId,ticket};
  void selectInitialAssistant();
 }
}
window.addEventListener('lifestream-auth',event=>syncAdministration(event.detail));
// The session request can finish before this script attaches its listener.
// Deduplicate by the actual session so an older event cannot reset selection.
void window.lifestreamAuth.ready.then(()=>syncAdministration(window.lifestreamAuth));
window.addEventListener('lifestream-audience',event=>{
 if(!event.detail?.privateAllowed){listingGeneration++;return;}
 // Initial sign-in can finish before a fresh audience observation. Recheck
 // only the outstanding startup selection, never a later manual choice.
 if(initialSelection&&!current)void selectInitialAssistant();
});

$('memory-results').addEventListener('click',async event=>{const button=event.target.closest('[data-memory-history-id]');if(!button||!current)return;try{const body=await api(`/api/admin/v1/assistants/${current.assistantId}/memories/${button.dataset.memoryHistoryId}/history`);const container=document.createElement('div');container.className='revision';for(const item of body.history){const line=document.createElement('p');line.textContent=`Revision ${item.revision}: ${item.eventType} · ${item.payload.proposedContent||item.payload.status||''}`;container.append(line);}const pending=body.history.filter(item=>item.eventType==='correctionProposed').at(-1);if(pending&&!body.history.some(item=>item.eventType==='correctionApplied')){const apply=document.createElement('button');apply.type='button';apply.textContent='Apply reviewed correction';apply.onclick=async()=>{try{await api(`/api/admin/v1/assistants/${current.assistantId}/memories/${button.dataset.memoryHistoryId}/correction`,{method:'POST',body:JSON.stringify({applyRevision:pending.revision,expectedRevision:Number(button.dataset.memoryCurrentRevision)})});await refreshMemory();show('Correction applied as a new record; original retained as superseded.');}catch(error){show(error.message,true)}};container.append(apply);}$('memory-results').append(container);}catch(error){show(error.message,true)}});

installations.push(import('./profile-builder.js').then(({installProfileBuilder})=>installProfileBuilder({anchor:relationshipTools,api,context:()=>current?{assistantId:current.assistantId,relationship}:null,show,onAdmitted:refreshRelationships})).catch(error=>show(error.message,true)));

installations.push(import('./relationship-admin.js').then(({installRelationshipAdministration})=>installRelationshipAdministration({anchor:relationshipTools,api,context:()=>current?{assistantId:current.assistantId,relationship}:null,show,refreshRelationship:refreshRelationships})).catch(error=>show(error.message,true)));
installations.push(import('./user-profile.js').then(({installUserProfile})=>installUserProfile({anchor:relationshipTools,api,context:()=>current?{assistantId:current.assistantId,assistantName:id=>assistantNames.get(id)}:null,show})).catch(error=>show(error.message,true)));

installations.push(import('./relationship-tuning.js').then(({installRelationshipTuning})=>installRelationshipTuning({anchor:relationshipConfigTools,api,context:()=>current?{assistantId:current.assistantId,relationship}:null,show})).catch(error=>show(error.message,true)));

const relationshipReadiness=document.createElement("section");relationshipReadiness.className="memory-tools relationship-readiness";document.querySelector(".editor").append(relationshipReadiness);
installations.push(import("./relationship-readiness.js").then(({installRelationshipReadiness})=>installRelationshipReadiness({anchor:relationshipReadiness,api,context:()=>current?{assistantId:current.assistantId,relationship}:null,show})).catch(error=>show(error.message,true)));
const relationshipRecovery=document.createElement('section');relationshipRecovery.className='memory-tools relationship-recovery';document.querySelector('.editor').append(relationshipRecovery);
installations.push(import('./relationship-recovery.js').then(({installRelationshipRecovery})=>installRelationshipRecovery({anchor:relationshipRecovery,api,context:()=>current?{assistantId:current.assistantId,relationship}:null,refreshRelationship:refreshRelationships,show})).catch(error=>show(error.message,true)));

window.addEventListener('lifestream-assistant',()=>{relationshipLoadVersion++;queueMicrotask(()=>{if(current)void refreshRelationships();});});
for(const kind of ['initiative','understanding']) { const anchor=document.createElement('section');anchor.className=`memory-tools relationship-${kind}`;document.querySelector('.editor').append(anchor);installations.push(import('./relationship-extensions.js').then(async({installRelationshipExtensions})=>{const context=()=>current?{assistantId:current.assistantId,relationship}:null;await installRelationshipExtensions({anchor,kind,api,context,show});if(kind==='understanding'){const {installExperience}=await import('./experience.js');installExperience({anchor,api,context});}}).catch(error=>show(error.message,true))); }
const savedVoiceTools=document.createElement('section');savedVoiceTools.className='memory-tools saved-voices';document.querySelector('.editor').append(savedVoiceTools);
installations.push(import('./saved-voices.js').then(({installSavedVoices})=>installSavedVoices({anchor:savedVoiceTools,api,context:()=>current?{assistantId:current.assistantId}:null,onActivated:async()=>{if(!current)return;const id=current.assistantId,value=await api(`/api/admin/v1/assistants/${id}`);if(current?.assistantId!==id)return;current=value;render();window.dispatchEvent(new CustomEvent('lifestream-assistant'));}})).catch(error=>show(error.message,true)));
const conversationRoom=document.createElement('section');conversationRoom.className='memory-tools conversation-room';document.querySelector('.editor').append(conversationRoom);
installations.push(import('./conversation-room.js').then(({installConversationRoom})=>installConversationRoom({anchor:conversationRoom,api,context:()=>current?{assistantId:current.assistantId,displayName:(current.profiles.find(p=>p.status==='active')||current.profiles.at(-1))?.displayName,relationship}:null})).catch(error=>show(error.message,true)));
const endpointConfiguration=document.createElement('section');document.querySelector('.editor').append(endpointConfiguration);
installations.push(import('./endpoint-configuration.js').then(({installEndpointConfiguration})=>installEndpointConfiguration({anchor:endpointConfiguration,api,context:()=>current?{assistantId:current.assistantId}:null})).catch(error=>show(error.message,true)));
const sessionDefinition=document.createElement('section');document.querySelector('.editor').append(sessionDefinition);
installations.push(import('./session-definition.js').then(({installSessionDefinition})=>installSessionDefinition({anchor:sessionDefinition,api})).catch(error=>show(error.message,true)));
const sessionHandoff=document.createElement('section');document.querySelector('.editor').append(sessionHandoff);
installations.push(import('./session-handoff.js').then(({installSessionHandoff})=>installSessionHandoff({anchor:sessionHandoff,api,context:()=>current?{assistantId:current.assistantId,relationship}:null})).catch(error=>show(error.message,true)));
Promise.all(installations).then(async()=>{const {installWorkflows}=await import('./workflows.js');installWorkflows();
const email=document.createElement('details');
email.className='email-settings';
email.innerHTML='<summary>Connections · Email</summary><section></section>';
document.querySelector('.relationship-config-tools').prepend(email);
const {installEmailSettings}=await import('./email-settings.js');
const settings=installEmailSettings({root:email.querySelector('section'),api:async(path,options)=>{
 const owner=window.lifestreamAuth.session;
 const binding=await window.lifestreamAuth.request('/api/auth/v1/user-context');
 if(options.signal?.aborted||window.lifestreamAuth.session!==owner||binding.impersonating!==false||binding.context?.effectiveUserId!==owner?.principalId||!email.open||email.closest('[data-view]')?.hidden||document.hidden||document.documentElement.dataset.audienceProtected==='true')throw Object.assign(Error('Email access changed'),{status:403});
 return api(path,{...options,headers:{'x-lifestream-user-context':binding.contextRef}});
},scope:()=>email.open&&!email.closest('[data-view]')?.hidden&&!document.hidden&&window.lifestreamAuth.session&&document.documentElement.dataset.audienceProtected!=='true'});
let emailOwnerKey=null;
const retireEmail=()=>{emailOwnerKey=null;settings.retire();};
const updateEmail=(event)=>{
 const authSession=window.lifestreamAuth.session;
 if(!email.open||email.closest('[data-view]')?.hidden||document.hidden){retireEmail();return;}
 if(!authSession||document.documentElement.dataset.audienceProtected==='true'){emailOwnerKey=null;settings.refresh();return;}
 const key=JSON.stringify([authSession.sessionId,authSession.principalId,current?.assistantId,current?.activeProfile?.profileId,
  current?.activeProfile?.revision,relationship?.relationshipId,relationship?.revision]);
 if(key===emailOwnerKey&&!['lifestream-audience','lifestream-session-context'].includes(event?.type))return;
 emailOwnerKey=key;
 settings.refresh();
};
email.addEventListener('toggle',updateEmail);
for(const event of ['lifestream-control-view','lifestream-auth','lifestream-audience','lifestream-assistant','lifestream-relationship','lifestream-session-context'])window.addEventListener(event,updateEmail);
document.addEventListener('visibilitychange',updateEmail);
window.addEventListener('pagehide',retireEmail);
window.addEventListener('pageshow',updateEmail);
const {installWorkspace}=await import('./workspace.js');installWorkspace();if(current)await refreshRelationships();}).catch(error=>{
  window.dispatchEvent(new Event('lifestream-control-unavailable'));
  show(error.message,true);
});

$('memory-results').addEventListener('click',async event=>{const button=event.target.closest('[data-memory-forget-id]');if(!button||!current)return;try{const path=`/api/admin/v1/assistants/${current.assistantId}/relationships/${button.dataset.memoryRelationship}`,value=await api(path);const result=await api(path+'/privacy',{method:'POST',body:JSON.stringify({action:'forget-derived-information',expectedRevision:value.relationship.revision,idempotencyKey:crypto.randomUUID(),targets:[{kind:'memory',id:button.dataset.memoryForgetId,revision:Number(button.dataset.memoryRevision)}]})});await refreshMemory();window.dispatchEvent(new CustomEvent('lifestream-relationship'));show(result.receipt.status==='completed'?'Memory payload forgotten; dependent context invalidated. External copies are not erased.':'Forgetting recorded; cleanup remains pending in Recovery & privacy.');}catch(error){show(error.message,true)}});
