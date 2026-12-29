import {referenceChoices,rollbackSelection,activeSource,referenceDraft} from './voice-reference-controls.js';
import {workspaceContextBinding} from './workspace-context.js';
import {installDailyDraftVoicePreview,installDailySavedVoicePreview,currentVoiceComparisonText} from './current-voice-preview.js';

const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const voiceRef=value=>typeof value==='string'&&value.startsWith('saved-voice:')&&uuid(value.slice(12));
const modes=['neutral','explanation','reassurance','concern','celebration','warning','emergency'];
const defaults=()=>({label:'',language:'en',description:'',seed:'0',deliveryMode:'neutral',pace:'0.5',energy:'0.4',referenceId:'',conditioningMode:'reference'});
// Non-idempotent owner API: an unconfirmed write is never repeated in this page session.
// Retain only scope identifiers, not draft text or voice/reference data.
const unconfirmed=new Set();
export function checkedVoiceCandidates(value,assistantId){
 if(!value||value.scope!=='saved-assistant-voice'||value.limit!==16||!Number.isSafeInteger(value.activeProfileRevision)||value.activeProfileRevision<1||!(value.activeVoiceRef===null||voiceRef(value.activeVoiceRef))||typeof value.providerBinding!=='string'||!/^[a-f0-9]{64}$/.test(value.providerBinding)||!Array.isArray(value.voices)||value.voices.length>16)throw Error('Invalid voice owner');
 const ids=new Set();const voices=value.voices.map(v=>{
  const s=v?.settings;if(!v||v.assistantId!==assistantId||!voiceRef(v.voiceRef)||ids.has(v.voiceRef)||!Number.isSafeInteger(v.revision)||v.revision<1||typeof v.label!=='string'||!v.label.trim()||v.label.length>80||typeof v.language!=='string'||!/^en(?:-[A-Z]{2})?$/.test(v.language)||typeof v.compatible!=='boolean'||!s||s.conditioningMode!==undefined&&!['reference','continuation'].includes(s.conditioningMode)||!modes.includes(s.deliveryMode)||!Number.isFinite(s.pace)||s.pace<0||s.pace>1||!Number.isFinite(s.energy)||s.energy<0||s.energy>1)throw Error('Invalid voice candidate');
  if(s.reference!==null&&(!s.reference||typeof s.reference.sha256!=='string'||!/^[a-f0-9]{64}$/.test(s.reference.sha256)))throw Error('Invalid reference digest');ids.add(v.voiceRef);return {voiceRef:v.voiceRef,revision:v.revision,label:v.label,language:v.language,compatible:v.compatible,deliveryMode:s.deliveryMode,pace:s.pace,energy:s.energy,retainedReference:s.reference!==null,hasTranscript:s.reference?.hasTranscript===true,referenceDigest:s.reference===null?null:s.reference?.sha256,conditioningMode:s.conditioningMode??null};
 });
 if(value.activeVoiceRef!==null&&!ids.has(value.activeVoiceRef))throw Error('Unavailable active voice');
 return {voices,rollback:rollbackSelection(value,voices),activeVoiceRef:value.activeVoiceRef,activeProfileRevision:value.activeProfileRevision,providerBinding:value.providerBinding};
}
export function candidateDraftBody(fields,controls){
 const label=fields.label.trim(),description=controls.description?fields.description.trim():'',seed=controls.description?Number(fields.seed):0,pace=Number(fields.pace),energy=Number(fields.energy);
 if(!label||label.length>80||fields.language!=='en'||description.length>300||/[()\r\n\x00-\x1f]/u.test(description)||controls.description&&String(fields.seed).trim()===''||!Number.isInteger(seed)||seed<0||seed>2147483647||!modes.includes(fields.deliveryMode)||String(fields.pace).trim()===''||String(fields.energy).trim()===''||!Number.isFinite(pace)||pace<0||pace>1||!Number.isFinite(energy)||energy<0||energy>1)throw Error('Invalid new voice candidate');
 return {label,language:'en',settings:{description,seed,deliveryMode:fields.deliveryMode,pace,energy,reference:null}};
}
export function installDailyVoiceCandidates({anchor,voiceDebug,targetAssistantId,api,capture,isCurrentOwner,authentication,controller,dialog,draftCoordinator,captureActivation,document:doc=globalThis.document,window:win=globalThis.window}){
 const read=controller?.read,readState=controller?.readScopeState,root=doc.createElement('section'),heading=doc.createElement('h3'),load=doc.createElement('button'),help=doc.createElement('p'),status=doc.createElement('p'),summary=doc.createElement('p'),form=doc.createElement('div'),list=doc.createElement('div');
 root.dataset.dailyVoiceCandidates='';heading.textContent='Voice candidates';load.type='button';load.textContent='Edit voice candidates';help.textContent='Try a different voice and save it for later. Choose Activate to use a saved voice.';status.setAttribute('role','status');status.setAttribute('aria-live','polite');form.hidden=true;
 const comparisonLabel=doc.createElement('label'),comparisonInput=doc.createElement('textarea'),comparisonHelp=doc.createElement('p');comparisonLabel.textContent='Shared candidate comparison text';comparisonInput.dataset.voiceComparison='';comparisonInput.maxLength=300;comparisonInput.rows=3;comparisonInput.value=currentVoiceComparisonText;comparisonLabel.append(comparisonInput);comparisonHelp.textContent='Use the same text to compare candidates. Editing it stops candidate previews. This text is not saved with your voices.';
 const comparisonValue=()=>{const text=comparisonInput.value.trim();return text&&text.length<=300?text:null;};
 const inputs={};for(const [key,label,type,max]of [['label','Candidate label','text',80],['language','Language','select'],['referenceId','Private reference','select'],['conditioningMode','Reference mode','select'],['description','Voice description','text',300],['seed','Seed','number'],['deliveryMode','Delivery','select'],['pace','Pace','number'],['energy','Energy','number']]){
  const wrapper=doc.createElement('label'),input=doc.createElement(type==='select'?'select':'input');wrapper.textContent=label;if(type!=='select')input.type=type;if(max)input.maxLength=max;input.name=key;
  if(key==='language'){const option=doc.createElement('option');option.value='en';option.textContent='English';input.append(option);}
  if(key==='seed'){input.min='0';input.max='2147483647';input.step='1';}if(key==='pace'||key==='energy'){input.min='0';input.max='1';input.step='0.01';}wrapper.append(input);form.append(wrapper);inputs[key]=input;
 }
 const option=(value,label)=>{const node=doc.createElement('option');node.value=value;node.textContent=label;return node;};
 const continuation=option('continuation','Continue with transcript');
 inputs.conditioningMode.append(option('reference','Voice with delivery hints'),continuation);
 const undo=doc.createElement('button'),hint=doc.createElement('p');
 undo.type='button';undo.hidden=true;
 hint.setAttribute('role','status');
 const supported=doc.createElement('p'),save=doc.createElement('button'),discard=doc.createElement('button');save.type=discard.type='button';save.textContent='Save inactive voice candidate';discard.textContent='Discard new candidate edits';form.append(supported,hint,save,discard);root.append(heading,load,help,status,summary,undo,form,list);anchor.append(root);
 let disposed=false,generation=0,pending=null,snapshot=null,loadedTicket=null,controls=null,baseline=null,draftPreview=null,rowSnapshot=null;
 const rows=new Map();
 const clearRows=()=>{const old=[...rows.values()];rows.clear();rowSnapshot=null;for(const row of old)row.previewOwner?.dispose();list.replaceChildren();};
 const invalidateSaved=()=>{for(const row of rows.values())row.previewOwner?.invalidate();};
 const scope=(interactive=true)=>{
  try{
   if(disposed||doc.hidden||!anchor.isConnected||anchor.hidden||anchor.closest('[hidden]')||interactive&&anchor.closest('[inert]')||!dialog.open||win.lifestreamAuth!==authentication||authentication?.mode!=='local-password'||win.lifestreamUserContext!==controller||controller?.read!==read||controller?.readScopeState!==readState||doc.documentElement.dataset.audienceProtected==='true'||!uuid(targetAssistantId))return null;
   const b=capture(),session=authentication.session;if(!b||b.session!==session||b.controller!==controller||!isCurrentOwner(b))return null;
   const state=readState.call(controller),envelope=read.call(controller),owner=workspaceContextBinding(envelope,session);
   if(state?.phase!=='ready'||state.busy!==false||envelope!==b.envelope||!owner||envelope.impersonating!==false||owner.actorId!==owner.effectiveUserId)return null;
   const after=readState.call(controller);if(after.phase!=='ready'||after.busy!==false||read.call(controller)!==envelope||authentication.session!==session||!isCurrentOwner(b))return null;
   return {binding:b,ownerKey:JSON.stringify(owner),writeKey:JSON.stringify([owner.actorId,owner.effectiveUserId,owner.sessionId,targetAssistantId]),generation};
  }catch{return null;}
 };
 const same=(ticket,interactive=true)=>{const now=scope(interactive);return !!ticket&&!!now&&generation===ticket.generation&&ticket.ownerKey===now.ownerKey&&['controller','session','envelope','epoch'].every(k=>ticket.binding[k]===now.binding[k]);};
 const values=()=>Object.fromEntries(Object.entries(inputs).map(([key,input])=>[key,input.value]));
 const dirty=()=>!!baseline&&same(loadedTicket,false)&&JSON.stringify(values())!==JSON.stringify(baseline);
 const fill=()=>{draftPreview?.invalidate();invalidateSaved();const v=defaults();for(const [key,input]of Object.entries(inputs))input.value=v[key];baseline=values();};
 const prepare=()=>{
  const fields=values(),body=candidateDraftBody(fields,controls);
  const draft=referenceDraft(fields,controls,snapshot,body.settings);
  return {fields,body:draft?{label:body.label,...draft}:body,draft,settings:body.settings};
 };
 const blocked=()=>!same(loadedTicket)||!snapshot||controls?.ready===false||!!pending||unconfirmed.has(loadedTicket?.writeKey)||unconfirmed.size>=128;
 const savedSelection=(voice,selected)=>{
  if(snapshot!==selected||blocked()||dirty()||!voice.compatible||!comparisonValue())return null;
  return {voiceRef:voice.voiceRef,revision:voice.revision,profileRevision:selected.activeProfileRevision,key:JSON.stringify([generation,loadedTicket.ownerKey,selected.providerBinding,selected.activeProfileRevision,voice.voiceRef,voice.revision,comparisonValue()])};
 };
 const drawList=()=>{
  if(rowSnapshot!==snapshot){
   clearRows();rowSnapshot=snapshot;if(!snapshot)return;
   if(!snapshot.voices.length){const empty=doc.createElement('p');empty.textContent='No saved voice candidates are listed for this Assistant.';list.append(empty);}
   const selected=snapshot;
   for(const voice of selected.voices){
    const row=doc.createElement('section'),name=doc.createElement('h4'),detail=doc.createElement('p'),activate=doc.createElement('button');name.textContent=voice.label;detail.textContent=(voice.voiceRef===selected.activeVoiceRef?'Active voice':'Inactive candidate')+' · '+voice.language+' · '+voice.deliveryMode+' · pace '+voice.pace+' · energy '+voice.energy+(voice.retainedReference?' · retained reference':'')+(voice.conditioningMode==='reference'?' · reference + expressive hints':voice.conditioningMode==='continuation'?' · transcript continuation':' · existing conditioning')+(voice.compatible?'':' · incompatible provider configuration');activate.type='button';activate.textContent='Activate saved voice';row.append(name,detail);list.append(row);
    const entry={voice,activate,previewOwner:null};rows.set(voice.voiceRef,entry);
    entry.previewOwner=installDailySavedVoicePreview({anchor:row,voiceDebug,targetAssistantId,api,capture,isCurrentOwner,authentication,controller,dialog,document:doc,window:win,comparison:()=>same(loadedTicket)?comparisonValue():null,saved:()=>savedSelection(voice,selected),onReviewed:()=>{if(rows.get(voice.voiceRef)===entry)render();}});
    row.append(activate);activate.onclick=event=>activateCandidate(event,entry);
   }
  }
  for(const entry of rows.values()){
   const eligible=!blocked()&&!dirty()&&entry.voice.compatible&&entry.voice.voiceRef!==snapshot.activeVoiceRef;
   entry.activate.disabled=!eligible;entry.previewOwner?.refresh();
  }
 };
 const render=()=>{
  load.disabled=!!pending||!scope()||dirty();
  const ready=same(loadedTicket)&&!!snapshot,busy=!ready||!!pending||!controls?.ready;
  let valid=false;
  const source=inputs.referenceId.value;
  const transcript=source==='active'?snapshot&&activeSource(snapshot)?.hasTranscript:
   controls?.references.find(item=>item.id===source)?.transcript;
  continuation.disabled=!transcript;
  const allowDescription=!source||controls?.combined&&inputs.conditioningMode.value==='reference';
  hint.textContent=!ready?'':!controls.ready?'The selected speech service is unavailable. Your saved voices are unchanged.':
   source&&!allowDescription&&inputs.description.value.trim()?'Clear the description to use this source or switch reference mode.':
   source&&inputs.conditioningMode.value==='continuation'?
    (transcript?'Continuation uses the saved transcript. Delivery hints do not apply.':'Choose a source with a saved transcript.'):
   source?'Reference audio stays on the host. Comparison text is spoken separately.':'';
  if(ready&&controls.ready)try{prepare();valid=true;}catch{}
  for(const [key,input] of Object.entries(inputs))input.disabled=busy||key==='language'||
   ['description','seed'].includes(key)&&!controls?.description||key==='description'&&!allowDescription&&!input.value||
   key==='referenceId'&&!controls?.reference||key==='conditioningMode'&&!source;
  undo.hidden=!ready||!snapshot?.rollback;
  undo.disabled=undo.hidden||blocked()||dirty();
  undo.textContent=undo.hidden?'':'Restore previous voice · '+snapshot.rollback.label;
  save.disabled=blocked()||!dirty()||!valid||snapshot?.voices.length>=16;
  discard.disabled=!!pending||!dirty();comparisonInput.disabled=busy;
  root.setAttribute('aria-busy',String(!!pending));drawList();draftPreview?.refresh();
 };
 const reset=()=>{draftPreview?.invalidate();comparisonInput.value=currentVoiceComparisonText;snapshot=null;loadedTicket=null;controls=null;baseline=null;inputs.referenceId.replaceChildren();undo.hidden=true;undo.textContent='';hint.textContent='';for(const input of Object.values(inputs))input.value='';form.hidden=true;summary.textContent='';supported.textContent='';clearRows();};
 const invalidate=()=>{generation++;if(pending?.dispatched&&!pending.confirmed&&pending.kind!=='load')unconfirmed.add(pending.ticket.writeKey);pending?.abort.abort();pending=null;reset();status.textContent='';draftCoordinator.invalidate();if(!disposed)render();};
 const apply=(value,ticket,retainControls=false)=>{
  const checked=checkedVoiceCandidates(value,targetAssistantId);if(!retainControls){if(!value.controls||typeof value.controls.description!=='boolean'||typeof value.controls.reference!=='boolean'||!Array.isArray(value.deliveryModes)||value.deliveryModes.length!==modes.length||!modes.every(m=>value.deliveryModes.includes(m)))throw Error('Unavailable voice controls');controls={description:value.controls.description,reference:value.controls.reference,
     ready:value.conditioning?.ready??true,combined:value.conditioning?.combined===true,
     references:value.library?referenceChoices(value.library):[]};inputs.deliveryMode.replaceChildren(...value.deliveryModes.map(mode=>{const option=doc.createElement('option');option.value=mode;option.textContent=mode;return option;}));}
  snapshot=checked;loadedTicket=ticket;form.hidden=false;
  const source=activeSource(checked);
  const current=source?.compatible&&source.retainedReference?[option('active','Keep current reference')]:[];
  inputs.referenceId.replaceChildren(option('','No reference'),...current,...controls.references.map(ref=>option(ref.id,ref.label)));
  summary.textContent=checked.activeVoiceRef?'Active voice · '+source.label:'Configured default voice remains active.';
  const available=[controls.description&&'Description',controls.reference&&'Reference',
   controls.combined&&'Reference with description'].filter(Boolean);
  supported.textContent=available.length?'Supported modes · '+available.join(' · '):
    'No optional voice conditioning is available for this provider.';
  if(controls.reference&&!controls.references.length&&!current.length)supported.textContent+=' No approved private samples are available.';
  return checked;
 };
 const loadCurrent=async intent=>{
  if(pending||dirty()||intent&&intent.isCurrent?.()!==true)return false;const ticket=scope();if(!ticket)return false;draftPreview?.invalidate();invalidateSaved();const op={kind:'load',ticket,abort:new AbortController(),dispatched:false};pending=op;render();status.textContent='Loading voice candidates…';let timer;
  try{const value=await Promise.race([Promise.resolve().then(()=>{if(pending!==op||!same(ticket)||intent&&intent.isCurrent?.()!==true)throw Error('Retired voice owner');const path='/api/admin/v1/assistants/'+targetAssistantId;
     return api(path+'/voices',{signal:op.abort.signal}).then(async result=>{
      if(!same(ticket)||pending!==op||!result.conditioning?.ready||!result.controls?.reference)return result;
      try{
       const library=await api(path+'/voice-references',{signal:op.abort.signal});
       if(!same(ticket)||pending!==op)throw Error('Voice owner changed.');
       return {...result,library};
      }catch{return result;}
     });}),new Promise((_,reject)=>{timer=setTimeout(()=>{op.abort.abort();reject(Error('Voice read deadline'));},6000);})]);if(pending!==op||!same(ticket)||intent&&intent.isCurrent?.()!==true)return false;apply(value,ticket);fill();status.textContent=unconfirmed.has(ticket.writeKey)?'An earlier candidate change is unconfirmed in this page session. Review the list; voice changes stay blocked. No request is repeated.':'Voice candidates loaded. New edits are local until you save an inactive candidate.';return true;
  }catch{if(pending===op&&same(ticket)){reset();status.textContent='Voice candidates are unavailable in this private scope. No settings changed.';}return false;}finally{clearTimeout(timer);if(pending===op){if(!same(op.ticket)){if(op.dispatched&&!op.confirmed&&op.kind!=='load')unconfirmed.add(op.ticket.writeKey);reset();status.textContent='The voice owner changed. Reopen candidates in a current private account.';}pending=null;render();}}
 };
 const saveCandidate=async event=>{
  if(event?.isTrusted!==true||blocked())return false;const ticket=scope();if(!ticket||!same(loadedTicket)||!dirty()||snapshot.voices.length>=16)return false;let body;
  try{body=prepare().body;}catch{status.textContent='Complete the candidate label and supported controls within their limits.';return false;}
  draftPreview?.invalidate();const before=snapshot,op={kind:'save',ticket,abort:new AbortController(),dispatched:false};pending=op;render();status.textContent='Saving inactive candidate…';let timer;
  try{
   const value=await Promise.race([Promise.resolve().then(()=>{if(pending!==op||!same(ticket))throw Error('Retired voice owner');op.dispatched=true;return api('/api/admin/v1/assistants/'+targetAssistantId+'/voices',{method:'POST',body:JSON.stringify(body),signal:op.abort.signal});}),new Promise((_,reject)=>{timer=setTimeout(()=>{op.abort.abort();reject(Error('Voice change deadline'));},10000);})]);
   if(pending!==op||!same(ticket))return false;const checked=checkedVoiceCandidates(value,targetAssistantId),created=value.voice;
   if(checked.activeVoiceRef!==before.activeVoiceRef||checked.activeProfileRevision!==before.activeProfileRevision||checked.providerBinding!==before.providerBinding||!created||created.assistantId!==targetAssistantId||!voiceRef(created.voiceRef)||before.voices.some(v=>v.voiceRef===created.voiceRef)||created.label!==body.label||
    (body.settings?created.language!==body.language||JSON.stringify(created.settings)!==JSON.stringify(body.settings):
     created.settings.reference?.sha256!==body.expectedReferenceSha256||
     ['description','seed','pace','energy','deliveryMode','conditioningMode'].some(key=>created.settings[key]!==body[key]))||created.providerBinding!==before.providerBinding||!checked.voices.some(v=>v.voiceRef===created.voiceRef)||checked.voices.length!==before.voices.length+1)throw Error('Unconfirmed saved candidate');
   for(const prior of before.voices)if(!checked.voices.some(v=>v.voiceRef===prior.voiceRef&&JSON.stringify(v)===JSON.stringify(prior)))throw Error('Other candidate changed');
   apply(value,ticket,true);fill();status.textContent='Inactive voice candidate saved. Your current voice and Assistant profile were not changed.';return true;
  }catch{if(op.dispatched)unconfirmed.add(ticket.writeKey);if(pending===op&&same(ticket))status.textContent=op.dispatched?'The candidate save could not be confirmed. Saving is blocked in this page session; no request will be repeated.':'The current voice scope changed. No candidate request was sent.';return false;}finally{clearTimeout(timer);if(pending===op){if(!same(op.ticket)){if(op.dispatched&&!op.confirmed&&op.kind!=='load')unconfirmed.add(op.ticket.writeKey);reset();status.textContent='The voice owner changed. Reopen candidates in a current private account.';}pending=null;render();}}
 };
 const activateCandidate=async(event,entry,restore=false)=>{
  if(event?.isTrusted!==true||blocked()||dirty())return false;
  if(restore?!snapshot.rollback:!entry||rows.get(entry.voice.voiceRef)!==entry||!entry.voice.compatible||entry.voice.voiceRef===snapshot.activeVoiceRef)return false;
  const ticket=scope(),before=snapshot;
  if(!ticket||!same(loadedTicket))return false;
  let handoff=null;try{const captured=captureActivation?.();if(typeof captured==='function')handoff=captured;}catch{}
  const body=restore?before.rollback.request:{voiceRef:entry.voice.voiceRef,expectedVoiceRevision:entry.voice.revision,expectedReferenceSha256:entry.voice.referenceDigest,expectedActiveRevision:before.activeProfileRevision},op={kind:'activate',ticket,abort:new AbortController(),dispatched:false};pending=op;draftPreview?.invalidate();invalidateSaved();render();status.textContent=restore?'Restoring previous voice…':'Activating saved voice…';let timer;
  try{
   const value=await Promise.race([Promise.resolve().then(()=>{if(pending!==op||!same(ticket))throw Error('Retired voice owner');op.dispatched=true;return api('/api/admin/v1/assistants/'+targetAssistantId+(restore?'/voices/rollback':'/voices/activate'),{method:'POST',body:JSON.stringify(body),signal:op.abort.signal});}),new Promise((_,reject)=>{timer=setTimeout(()=>{op.abort.abort();reject(Error('Voice activation deadline'));},10000);})]);
   if(pending!==op||!same(ticket))return false;const checked=checkedVoiceCandidates(value,targetAssistantId),profile=value.profile;
   if(checked.activeVoiceRef!==body.voiceRef||checked.activeProfileRevision<=before.activeProfileRevision||checked.providerBinding!==before.providerBinding||JSON.stringify(checked.voices)!==JSON.stringify(before.voices)||!profile||profile.assistantId!==targetAssistantId||!uuid(profile.profileId)||profile.status!=='active'||profile.voiceProfile!==body.voiceRef||profile.revision!==checked.activeProfileRevision)throw Error('Unconfirmed voice activation');
   op.confirmed=true;clearTimeout(timer);apply(value,ticket,true);fill();status.textContent='Saved voice activated. Reopen Assistants and choose this profile to refresh the current conversation voice.';
   if(handoff){
    let refreshed=false;try{refreshed=await handoff(Object.freeze({assistantId:targetAssistantId,profileId:profile.profileId,profileRevision:profile.revision,voiceRef:body.voiceRef,expectedActiveRevision:before.activeProfileRevision}))===true;}catch{}
    if(same(ticket))status.textContent=refreshed?'Saved voice activated and the current Assistant refreshed.':'Saved voice activated. The current view was kept; reopen Assistants and choose this profile when ready.';
   }
   return true;
  }catch(error){
   const conflict=error?.status===409;if(op.dispatched&&!op.confirmed&&!conflict)unconfirmed.add(ticket.writeKey);
   if(pending===op&&same(ticket)){if(conflict)reset();status.textContent=conflict?'The Assistant or candidate changed. Refresh candidates, select the saved voice again.':op.dispatched?'The voice activation could not be confirmed. Voice changes are blocked in this page session; no request will be repeated.':'The current voice scope changed. No activation request was sent.';}
   return false;
  }
  finally{clearTimeout(timer);if(pending===op){if(!same(ticket)){if(op.dispatched&&!op.confirmed)unconfirmed.add(ticket.writeKey);reset();status.textContent='The voice owner changed. Reopen candidates in a current private account.';}pending=null;render();}}
 };
 undo.onclick=event=>activateCandidate(event,null,true);
 const draftOwner={id:'daily-voice-candidates-'+targetAssistantId,destination:'assistants',scope:()=>same(loadedTicket,false)?JSON.stringify([loadedTicket.ownerKey,loadedTicket.binding.epoch,generation,snapshot?.providerBinding]):null,isDirty:dirty,discard:()=>{if(pending||!same(loadedTicket,false))return false;fill();queueMicrotask(()=>{if(!disposed)render();});return true;},focus:()=>inputs.label.focus()};const unregister=draftCoordinator.register(draftOwner);
 for(const input of Object.values(inputs))input.addEventListener('input',()=>{if(same(loadedTicket)&&!pending){draftPreview?.invalidate();invalidateSaved();status.textContent='Unsaved new-candidate edits. Saving creates an inactive candidate; it never activates a voice.';render();}});
 load.onclick=event=>event?.isTrusted===true?loadCurrent():false;save.onclick=saveCandidate;discard.onclick=event=>{if(event?.isTrusted===true&&draftOwner.discard())status.textContent='New-candidate edits discarded. No saved voice changed.';};
 comparisonInput.addEventListener('input',()=>{if(same(loadedTicket)&&!pending){draftPreview?.invalidate();invalidateSaved();status.textContent=comparisonValue()?'Comparison text changed for candidate previews only. Preview again if desired.':'Enter comparison text of 1–300 characters to preview a candidate.';render();}});
 const events=['lifestream-auth','lifestream-user-context','lifestream-audience','lifestream-shell-scope','lifestream-assistant','lifestream-session-context'];for(const name of events)win.addEventListener(name,invalidate);doc.addEventListener('visibilitychange',invalidate);dialog.addEventListener('close',invalidate);
 const dispose=()=>{if(disposed)return;disposed=true;invalidate();draftPreview?.dispose();unregister();for(const name of events)win.removeEventListener(name,invalidate);doc.removeEventListener('visibilitychange',invalidate);dialog.removeEventListener('close',invalidate);win.removeEventListener('pagehide',dispose);root.remove();};win.addEventListener('pagehide',dispose);
 const auditionAnchor=doc.createElement('section');form.append(comparisonLabel,comparisonHelp,auditionAnchor);
 draftPreview=installDailyDraftVoicePreview({anchor:auditionAnchor,voiceDebug,targetAssistantId,api,capture,isCurrentOwner,authentication,controller,dialog,document:doc,window:win,comparison:()=>same(loadedTicket)?comparisonValue():null,draft:()=>{if(blocked()||!dirty())return null;try{const {fields:displayed,draft,settings}=prepare();return {settings,...(draft?{voiceDraft:draft}:{}),profileRevision:snapshot.activeProfileRevision,key:JSON.stringify([generation,loadedTicket.ownerKey,snapshot.providerBinding,snapshot.activeProfileRevision,displayed,comparisonValue()])};}catch{return null;}}});
 invalidate();return {invalidate,dispose,open:loadCurrent,focus:()=>inputs.label.focus()};
}
