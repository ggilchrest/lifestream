const sha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);

export function referenceChoices(value) {
 if(value?.scope!=='assistant-voice-references'||!Array.isArray(value.references)||value.references.length>64)
  throw Error('Reference list unavailable.');
 const seen=new Set();
 return value.references.map(item=>{
  if(!uuid(item?.id)||seen.has(item.id)||!sha(item.sha256)||typeof item.label!=='string'||!item.label.trim()||
   item.label.length>80||item.sampleRateHz!==16000||!Number.isFinite(item.durationMs)||item.durationMs<2000||item.durationMs>20000)
    throw Error('Unexpected voice source.');
  seen.add(item.id);
  return {id:item.id,label:item.label,digest:item.sha256,transcript:item.hasTranscript===true};
 });
}

export function rollbackSelection(value,voices){
 const r=value.rollback;
 if(r==null)return null;
 const prior=r.voiceRef===null?{revision:1,compatible:true,referenceDigest:null,label:'Configured default'}:
   voices.find(voice=>voice.voiceRef===r.voiceRef);
 if(!prior?.compatible||r.voiceRef===value.activeVoiceRef||prior.revision!==r.expectedVoiceRevision||
    !Number.isSafeInteger(r.previousProfileRevision)||r.previousProfileRevision<1||
    r.expectedActiveRevision!==value.activeProfileRevision||r.expectedProviderBinding!==value.providerBinding||
    r.expectedReferenceSha256!==prior.referenceDigest)throw Error('Previous voice is unavailable.');
 return {label:prior.label,request:{
  expectedActiveRevision:r.expectedActiveRevision,expectedVoiceRevision:prior.revision,voiceRef:r.voiceRef,
  expectedReferenceSha256:prior.referenceDigest,previousProfileRevision:r.previousProfileRevision,
  expectedProviderBinding:value.providerBinding
 }};
}

export function activeSource(snapshot) {
 return snapshot.activeVoiceRef===null?{revision:1,compatible:true}:
   snapshot.voices.find(item=>item.voiceRef===snapshot.activeVoiceRef);
}

export function referenceDraft(fields,controls,snapshot,settings) {
 if(!fields.referenceId)return null;
 const source=activeSource(snapshot);
 const fromActive=fields.referenceId==='active';
 const reference=fromActive?{digest:source?.referenceDigest,transcript:source?.hasTranscript}:
   controls.references.find(item=>item.id===fields.referenceId);
 if(!controls.reference||!source?.compatible||!sha(reference?.digest)||
   !['reference','continuation'].includes(fields.conditioningMode))throw Error('Select a private source.');
 const continuation=fields.conditioningMode==='continuation';
 if(continuation&&!reference.transcript)throw Error('This sample has no saved transcript.');
 if(settings.description&&(continuation||!controls.combined))throw Error('Remove the description for this mode.');
 const {description,seed,deliveryMode,pace,energy}=settings;
 return {
  sourceVoiceRef:snapshot.activeVoiceRef,expectedSourceRevision:source.revision,
  expectedActiveRevision:snapshot.activeProfileRevision,expectedReferenceSha256:reference.digest,
  ...(!fromActive?{referenceId:fields.referenceId}:{}),
  conditioningMode:fields.conditioningMode,description,seed,deliveryMode,pace,energy
 };
}
