import type {VoxCpmProvider} from '@lifestream/providers-voxcpm';
import {SavedVoiceAdministration,SavedVoiceError,voiceSummary} from '../admin/saved-voices.ts';
import type {VoiceReferenceLibrary} from '../admin/voice-reference-library.ts';
import {deliveryModes,parseVoiceSettings,supportedConditioning} from './voice-settings.ts';

type Scope={
 assistantId:string;principalId:string;sessionId:string;binding:string;previewBinding:string;
 admin:SavedVoiceAdministration;library:VoiceReferenceLibrary;provider:VoxCpmProvider|undefined;
 assertCurrent:()=>void;canReadReference:boolean;signal:AbortSignal;
 changed:(activated:boolean)=>void;
};

/** Route-independent application of an authenticated request. Only the
 * current provider can qualify a new candidate, activation or rollback.
 * Losing the provider leaves inspection and explicit removal available. */
export async function savedVoiceRequest(scope:Scope,action:'inspect'|'remove'|'activate'|'rollback'|'save',body:Record<string,unknown>) {
 const {admin,binding,provider,assistantId,principalId,sessionId,signal}=scope;
 const current=()=>{signal.throwIfAborted();scope.assertCurrent();};
 current();
 if(action==='remove'){
  if(Object.keys(body).sort().join()!=='expectedRevision,voiceRef'||typeof body.voiceRef!=='string'||!Number.isSafeInteger(body.expectedRevision))
    throw new SavedVoiceError('Choose the current candidate revision.');
  admin.repository.remove(assistantId,body.voiceRef,body.expectedRevision as number);
  scope.changed(false);
  return {status:200,data:admin.inspect(assistantId,binding)};
 }
 const probe=await provider?.probeConditioning(signal);
 current();
 const controls=probe?.controls??{description:false,reference:false,deliveryHints:false};
 const conditioning={ready:probe?.ready===true,combined:probe?.combined===true};
 const available={...controls,combined:conditioning.combined};
 const directory=()=>({...admin.inspect(assistantId,binding),controls,conditioning,deliveryModes});
 if(action==='inspect')return {status:200,data:directory()};
 if(!conditioning.ready)return {status:503,data:{code:'tts_unavailable',message:'The selected voice provider revision is unavailable.'}};
 if(action==='activate'||action==='rollback'){
  if(typeof body.voiceRef==='string'){
   const selected=admin.definition(assistantId,body.voiceRef,binding);
   if(!supportedConditioning(parseVoiceSettings(selected.settings),available))
    throw new SavedVoiceError('The candidate uses a conditioning mode this provider cannot apply.');
  }
  current();
  const profile=action==='rollback'?admin.rollback(assistantId,principalId,body,binding):
   admin.activate(assistantId,principalId,sessionId,body,binding,scope.previewBinding);
  scope.changed(true);
  return {status:200,data:{profile,...directory()}};
 }
 const selection=scope.canReadReference&&typeof body.referenceId==='string'?
   scope.library.select({principalId,assistantId},body.referenceId):undefined;
 if(body.referenceId!==undefined&&!selection)throw new SavedVoiceError('Selected reference is unavailable.',404);
 current();
 const voice=Object.hasOwn(body,'sourceVoiceRef')?admin.derive(assistantId,body,binding,available,selection):
  admin.create(assistantId,body,binding,available);
 return {status:201,data:{voice:voiceSummary(voice),...directory()}};
}
