import {createHash} from 'node:crypto';
import {inspectTiming,type TimingAdapter} from '@lifestream/runtime/voice/segment-timing';
import type {Database} from '@lifestream/storage-sqlite';
import type {SessionHandoffService} from '@lifestream/runtime/endpoints/handoff';
import type {UrgentAttentionSettings} from '@lifestream/storage-sqlite';
import type {RuntimeConfig} from '../config/schema.ts';
import {PresentationPackages,PresentationSelection} from '../admin/presentation-packages.ts';
import {SavedVoiceAdministration,savedVoiceConfiguration} from '../admin/saved-voices.ts';
import {endpointRoute,readSessionEndpoint} from './session-context.ts';

/** Read-only projection. Canonical settings and activation remain with their existing owners. */
export function inspectEndpointConfiguration(input:{database:Database;interruption?:Pick<UrgentAttentionSettings,'revision'|'modality'|'quietHours'|'snoozedUntil'>;speechTiming?:TimingAdapter;handoffAvailable?:boolean;config:RuntimeConfig;principalId:string;sessionId:string;assistantId?:string;personaRevision?:string;catalog:PresentationPackages;selection:PresentationSelection;voices:SavedVoiceAdministration;ownership:SessionHandoffService;audience:unknown;privateContextAllowed:boolean;providers:Record<string,{status:string;fixture?:boolean}|undefined>}) {
 const session=readSessionEndpoint(input.database,input.sessionId),endpoint=session.endpoint;
 const profile=input.assistantId?input.voices.activeProfile(input.assistantId):undefined;
 const audioOnly=endpoint?.endpointClass==='voiceOnly';
 const route=endpointRoute(input.database,endpoint);
 const packages=endpoint&&!audioOnly?input.catalog.list(input.principalId):[];
 const selection=endpoint&&!audioOnly?input.selection.readVisible(input.principalId,endpoint.endpointId,input.sessionId,input.catalog,packages):null;
 const chosen=selection?.override??selection?.default??{id:'neutral',digest:'neutral-v1',revision:0};
 const pack=chosen.id==='neutral'?undefined:packages.find(p=>p.id===chosen.id&&p.digest===chosen.digest);
 const available=chosen.id==='neutral'&&chosen.digest==='neutral-v1'||!!pack;
 let voice:{source:string;voiceRef:string|null;revision:number|null;compatible:boolean;reason:string|null};
 try {const bound=input.voices.resolve(input.assistantId,savedVoiceConfiguration(input.config));voice={source:profile?.voiceProfile?'activeAssistantVoice':'configuredVoiceDefault',voiceRef:bound.voiceProfile.voiceRef,revision:bound.voiceProfile.revision,compatible:true,reason:null};}
 catch {voice={source:'activeAssistantVoice',voiceRef:typeof profile?.voiceProfile==='string'?profile.voiceProfile:null,revision:null,compatible:false,reason:'The active voice reference is unavailable for this provider configuration. Review Saved voice; no replacement is selected.'};}
 const lease=input.ownership.currentLease(input.sessionId),owned=!!lease&&input.ownership.owns(lease);
 const timing=inspectTiming(input.speechTiming,48000);
 const speechMap=pack?.manifest.speech;
 const amplitude=!audioOnly&&available&&(chosen.id==='neutral'||pack?.manifest.capabilities.lipSync==='amplitude');
 const rendererSupportsTrack=!!speechMap&&speechMap.cueSet===timing.cueSet;
 const negotiated=route.output.includes('audio');
 const compatible=route.compatible&&(!negotiated||(voice.compatible&&input.providers.tts?.status==='healthy'&&
   (!route.input.includes('audio')||input.providers.stt?.status==='healthy')));
 const routeReason=!endpoint?'Bind a logical endpoint first.':!route.compatible?'The logical route is unavailable. Review this sign-in.':null;
 const deviceReason=routeReason??(compatible?null:'Speech transport or the selected voice is unavailable. No automatic provider change.');
 const privacy=endpoint?.privacyClass==='personal'&&input.privateContextAllowed;
 const interruption=input.interruption;
 const appearanceSource=audioOnly?'audioOnly':selection?.override?'sessionOverride':selection?.default?'endpointDefault':'neutralFallback';
 const appearanceReason=audioOnly?'No visual output on this audio-only route.':available?null:'Selected appearance is unavailable. Review the pinned selection.';
 const facet=<T>(value:T,source:string,revision:string|number|null,compatible:boolean|null,reason:string|null)=>({value,source,revision,compatible,reason});
 const value={
  effective:{
    identity:facet({assistantId:input.assistantId??null,profileId:profile?.profileId??null},'activeAssistantProfile',profile?.revision??null,!!profile,profile?null:'Select an active Assistant.'),
    persona:facet({profileId:profile?.profileId??null},'activePersona',input.personaRevision??null,!!input.personaRevision,input.personaRevision?null:'No active persona is available.'),
    voice:facet({voiceRef:voice.voiceRef},voice.source,voice.revision,voice.compatible,voice.reason),
    appearance:facet(audioOnly?null:{id:chosen.id,digest:chosen.digest},appearanceSource,audioOnly?null:chosen.revision,!audioOnly&&available,appearanceReason),
    privacy:facet({scope:privacy?'authenticatedSession':'unknown',speaker:endpoint?.speakerIdentity??'unavailable'},'sessionAndCurrentAudience',session.revision,privacy,privacy?null:'Private context is withheld until both disclosure and audience allow it.'),
    accessibility:facet({reducedMotion:'readOnCurrentDisplay',visualRequired:false},'endpointHost',null,null,'The host applies the current display preference. No physical setting was inferred.'),
    interruption:facet(interruption?{modality:interruption.modality,quietHours:interruption.quietHours,snoozedUntil:interruption.snoozedUntil}:null,
      'urgentAttention',interruption?.revision??null,interruption?interruption.modality!=='speech'||negotiated:null,
      !interruption?'No current authorized interruption configuration.':interruption.modality==='speech'&&!negotiated?'Audio is not negotiated.':null),
    route:facet(route,'sessionEndpoint',route.registryRevision,route.compatible,routeReason),
    device:facet({transport:negotiated?'speech':'text',physicalReadiness:'notObserved',health:route.health},'endpointAndProviders',route.revision,compatible,deviceReason)
  },
  schemaVersion:'1.0.0',readOnly:true,
  session:{revision:session.revision,endpointId:endpoint?.endpointId??null,endpointRevision:endpoint?.configurationRevision??null,endpointClass:endpoint?.endpointClass??null},
  assistant:{assistantId:input.assistantId??null,profileId:profile?.profileId??null,profileRevision:profile?.revision??null,personaRevision:input.personaRevision??null,source:profile?'activeAssistantProfile':'noActiveProfile',endpointPersonaOverride:'notConfigured'},
  disclosure:{selectedScope:endpoint?.privacyClass==='personal'?'authenticatedSession':'unknown',effectiveScope:input.privateContextAllowed?'authenticatedSession':'unknown',source:'currentSessionChoiceAndAudience',audience:input.audience,speakerIdentity:endpoint?.speakerIdentity??'unavailable'},
  modalities:{negotiatedInput:endpoint?.inputModalities??[],negotiatedOutput:endpoint?.outputModalities??[],source:'currentSessionNegotiation',inference:input.providers.inference?.status??'unavailable',speechRecognition:input.providers.stt?.status??'unavailable',speechGeneration:input.providers.tts?.status??'unavailable',physicalCapture:'notObserved',physicalAudibility:'notObserved'},
  voice,
  speechTiming:{
    ...timing,applied:'notObserved',rendererSupportsTrack,
    configurationSource:input.speechTiming?'hostAdapter':'builtIn',credentialRequirement:'noneInClient',
    rendererCueSet:speechMap?.cueSet??null,poses:speechMap?Object.keys(speechMap.poses).sort():[],
    poseTransitionMs:speechMap?Math.round((speechMap.transitionSeconds??.04)*1000):null,
    supportedModes:{amplitude,pairedRecording:!!speechMap,timedSpeech:timing.timedSpeech&&rendererSupportsTrack},
    fallback:amplitude?'amplitude':'audioOnly',calibration:timing.toleranceMs===null?'unqualified':'declared',
    playbackClocks:{browser:'AudioContext.currentTime',phone:'AVAudioPlayerNode.playerTime'}
  },
  presentation:{source:appearanceSource,required:false,selected:{id:chosen.id,digest:chosen.digest,revision:chosen.revision},available:available&&!audioOnly,label:audioOnly?'Audio only':pack?.label??(chosen.id==='neutral'?'Constellation':'Unavailable pinned appearance'),defaultRevision:selection?.default?.revision??0,overrideRevision:selection?.overrideRevision??0,renderer:audioOnly?'none':pack?.manifest.renderer??(chosen.id==='neutral'?'neutral':'unavailable'),reason:audioOnly?appearanceReason:available?null:'Saved appearance bytes are unavailable. Explicit reselection is required; changed bytes are not adopted.',playback:'endpointLocalNotObserved'},
  audioOwnership:{active:owned,endpointId:owned?lease!.ownerEndpointId:null,revision:owned?lease!.revision:null,expiresAt:owned?lease!.expiresAt:null,scope:'currentSessionOnly'},
  handoff:{declaredSupport:endpoint?.handoffSupport??'none',administrationAvailable:input.handoffAvailable===true,reason:input.handoffAvailable?'A reviewed between-turn move is available under Session disclosure. It requires a fresh independently ready destination; physical capture and authority do not transfer.':'Handoff is unavailable without the composition-supplied local session environment identity.'},
  precedence:['Current session disclosure and current audience must both permit private context.','Session appearance override takes precedence over the saved endpoint default, then the neutral fallback.','Assistant identity/persona and saved voice come from the active profile. Appearance does not replace them.','Per-turn voice overrides, reduced motion, output enablement and browser capture are endpoint-local; inspect Conversation for their current state.'],
  limitations:['This snapshot does not change settings, activate an Assistant, start playback or grant authority.','Provider availability is separate from negotiated modalities and physical device permission.','No renderer is required to inspect text/audio configuration.','Refresh after edits in another tab; active interactions retain their own revision fences.']
 };
 return {...value,sourceRevision:createHash('sha256').update(JSON.stringify(value)).digest('hex')};
}
