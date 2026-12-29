// Test-only session driver. The selector, immutable context, utterance
// framing, synthesis dispatch, PCM accounting and settlement are real owners.
import {randomUUID,createHash} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import {AudioSession} from '../apps/server/src/runtime/audio.ts';
import {VisualInputHost} from '../apps/server/src/runtime/visual-input.ts';
import {createPreparedTurnBinding} from '../packages/runtime/dist/inference/prompt.js';
import {lines} from './visual-speech-samples.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const line=value=>JSON.stringify(value)+'\n';
const time=()=>performance.now();
function makeFrame(format,bytes,sequence=0,sampleOffset=0){
 return {format,frameId:randomUUID(),sequence,sampleOffset,sampleCount:bytes.length/2,dataBase64:bytes.toString('base64')};
}
const inputFormat={encoding:'pcm_s16le',sampleRateHz:16000,channels:1};
export function localVision({provider,enabled=true,idle=()=>true,clock=time,utc=Date.now,onPublication,limits}={}){
 const assistantId=randomUUID(),principalId=randomUUID(),sessionId=randomUUID(),endpointId=randomUUID(),environmentId=randomUUID();
 const actor={assistantId,principalId,sessionId};
 const scope={...actor,conversationId:randomUUID(),endpointId,relationshipId:null};
 const source={bindingRef:randomUUID(),connected:true,configurationRevision:1};
 const authority={sourceConnected:true,devicePermission:true,hostCaptureLease:true,interpretationAllowed:true,remoteEgressAllowed:false,foregroundVisible:true};
 const endpointClockId=randomUUID();
 const host=new VisualInputHost({scopeFor:()=>({...scope,environmentId,sessionRevision:1,audienceRevision:1,scopeGeneration:1}),
  sourceFor:()=>source,captureAuthority:()=>authority,optionalWorkReady:idle,monotonicMs:clock,utcMs:utc,
  ...(onPublication?{memorySelection:publication=>{onPublication(publication);return null;}}:{}),
  ...(limits?{bounds:limits}:{}),...(enabled?{provider}:{})});
 const expected={expectedConversationId:scope.conversationId,expectedRelationshipId:null};
 let lease,sequence=0;
 function authorize(){
  const offer=host.capabilities(actor,['1.0.0']);
  if(!enabled){
   if(offer.available||offer.camera.captureActive)throw Error('disabled camera active');
   return;
  }
  if(!offer.available)throw Error('fixture perception unavailable');
  const command={idempotencyKey:randomUUID(),expectedRevision:offer.camera.revision,endpointClockId,
   endpointReceivedMonotonicMs:clock(),challengeId:offer.negotiation.challenge.id};
  lease=host.camera(actor,lease?{...command,action:'renew',leaseId:lease.leaseId}:{...command,action:'enable'});
 }
 authorize();
 const dispose=()=>{
  if(lease)host.camera(actor,{action:'stop',expectedRevision:0,idempotencyKey:randomUUID(),leaseId:lease.leaseId});
  lease=null;
 };
 return {host,actor,scope,environmentId,expected,authority,authorize,dispose,
  async batch(frames){
   if(!lease)throw Error('no active lease');
   const parts=new Map();
   const metadata={leaseId:lease.leaseId,endpointClockId,correlationId:randomUUID(),
    frames:frames.map(({bytes,at})=>{
     const frameId=randomUUID();parts.set(frameId,bytes);
     return {frameId,sequence:sequence++,capturedMonotonicMs:at,clockMappingId:lease.clockMappingId,mediaType:'image/png',sha256:sha(bytes)};
    })};
   try{return await host.batch(actor,metadata,parts,()=>{for(const bytes of parts.values())bytes.fill(0);});}
   finally{for(const bytes of parts.values())bytes.fill(0);}
  },
  close(){try{dispose();}finally{host.close();}}
 };
}

export async function startUtterance(vision,{text,recordings,playback,interrupt=false,onSelected,reply}){
 const {host,actor,scope,environmentId,expected}=vision;
 const audioInputId=randomUUID(),events=[],output=[],errors=[],marks={};
 let session,accepted=false,turnId,samples=0,completed=0,releases=0,terminal,selected,request,spoken,stopRequested=false;
 const send=message=>session.message(JSON.stringify(message));
 const socket={readyState:1,close(){accepted=false;},send(raw){
  const value=JSON.parse(raw);
  if(value.type==='accepted')accepted=true;
  if(value.type==='turnStarted')turnId=value.interactionTraceId;
  if(value.type==='error')errors.push(value.problem?.code??'wire_failure');
  if(value.type==='stopPlayback'&&value.interactionTraceId===turnId){marks.stopIssued=time();stopRequested=true;}
  if(value.type==='response'&&value.event.payload.type==='terminal'){
   if(terminal)errors.push('duplicate_terminal');
   terminal=value.event.payload.state;
  }
  if(value.type==='audio'){
   const f=value.chunk.frame;
   if(value.interactionTraceId!==turnId||f.sampleOffset!==samples||stopRequested)errors.push('output_gap_or_late_frame');
   const bytes=Buffer.from(f.dataBase64,'base64');
   if(bytes.length!==f.sampleCount*2)errors.push('output_size');
   samples+=f.sampleCount;output.push(bytes);marks.firstPacket??=time();
  }
  events.push(value.type);
 }};
 const utterance=recordings?recordings(text,16000):Buffer.alloc(9600,1);
 const deps={
  prepare({userInput,submissionId}){
   if(userInput&&submissionId!==turnId)throw Error('unexpected utterance owner');
   if(userInput)marks.preparedStart=time();
   const available=host.contextAvailability(actor,expected),runtime='synthetic-visual-audio';
   const binding=createPreparedTurnBinding({scope,viewId:randomUUID(),revision:1,invalidationKey:randomUUID(),conversation:'[]',
    sourceRevisions:{runtime,...(available?{visual:String(available.sourceRevision)}:{})}});
   const selection=host.selectContext(actor,{...expected,viewId:binding.viewId,revision:binding.revision,invalidationKey:binding.invalidationKey,
    conversation:binding.conversation,topic:userInput??'',explicitQuestion:false,allowAside:!!userInput});
   const view=selection.view;
   if(userInput){selected=selection;marks.preparedEnd=time();onSelected?.(selection);}
   return {assistantId:actor.assistantId,endpointId:scope.endpointId,preparedTurnBinding:binding,visualSelection:selection,
    ...(view?{preparedVisualContext:view}:{}),conversation:{read:()=>binding.conversation,remember(){}},
    visualTurnEvidence:host.turnEvidence(actor,selection,binding,environmentId),
    runtimeSelfContext:{sourceRevision:runtime,runtimeStatus:'ready',
     inputModalities:{text:'active',microphone:'activeForSession',visual:available?'activeForSession':'notConfigured'},
     outputModalities:{text:'active',speechGeneration:'healthy',speechDelivery:'notObserved',presentation:'notConfigured'},
     endpointScope:'sessionEndpoint',audienceScope:'authenticatedSession',permissionState:'authenticatedSession',
     limitations:['Synthetic source and software speech observation only.']},
    isCurrent:()=>!view||host.contextCurrent(view),onCompleted:()=>{completed++;if(view)host.markContextUsed(view);}};
  },
  outputLease:()=>({current:()=>!stopRequested,release(){releases++;}}),
  failureDiagnostic:event=>errors.push(event.stage+'_'+event.code),
  stt:{async *transcribe(_request,frames){
   const audio=[];
   for await(const item of frames)if(item.type==='frame')audio.push(Buffer.from(item.frame.dataBase64,'base64'));
   if(!Buffer.concat(audio).equals(utterance))throw Error('recognition fixture mismatch');
   marks.recognized=time();
   yield {kind:'data',payload:{type:'committed',text}};yield {kind:'terminal',outcome:'succeeded'};
  }},
  inference:{async *generate(value){
   if(request||value.scope.interactionId!==turnId)throw Error('wrong or duplicate request');
   request=value;marks.inference=time();
   const answer=reply?reply(value):lines.answer;
   yield {kind:'text',text:line({version:'voice-response/1'})};
   marks.firstUsefulToken=time();yield {kind:'text',text:line({channel:'speech',text:answer})};
   yield {kind:'done'};
  }},
  tts:{async *synthesize(value){
   if(value.delivery.interactionId!==turnId||spoken!==undefined)throw Error('speech scope mismatch');
   spoken=value.text;marks.synthesis=time();
   const bytes=recordings?recordings(spoken,48000):Buffer.alloc(960,1);
   for(let start=0;start<bytes.length;start+=9600){
    yield {kind:'data',segmentId:value.segmentId,frame:makeFrame(value.format,bytes.subarray(start,start+9600),start/9600,start/2)};
   }
   yield {kind:'terminal',outcome:'succeeded'};
  }}
 };
 session=new AudioSession(socket,deps,scope.sessionId);
 await send({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId:scope.sessionId,
  assistantId:scope.assistantId,endpointId:scope.endpointId,audioInputId,expectedSessionRevision:1,format:inputFormat}});
 if(!accepted){session.close();throw Error('speech start declined');}
 let submitted=0,sequence=0;
 const feed=async until=>{
  const last=Math.min(until,utterance.length/2);
  while(submitted<last){
   const end=Math.min(submitted+3200,last);
   await send({type:'frame',audioInputId,frame:makeFrame(inputFormat,utterance.subarray(submitted*2,end*2),sequence++,submitted)});
   submitted=end;
  }
 };
 const close=()=>{session.close();for(const chunk of output)chunk.fill(0);};
 return {feed,close,async commit(){
  await feed(utterance.length/2);
  marks.commit=time();
  await send({type:'commitTurn',audioInputId,nextSequence:sequence,sampleCount:submitted});
  if(terminal!=='completed'||!turnId||!selected||!samples||!request||!spoken||errors.length)
   throw Error('invalid synthetic turn '+JSON.stringify({terminal,errors,events:events.slice(-14)}));
  let played;
  if(playback){
   const raw=Buffer.concat(output);
   try{
    played=await playback.play(raw,interrupt?async()=>{
     marks.barge=time();
     await send({type:'interrupt',interactionTraceId:turnId,reason:'bargeIn'});
     return stopRequested;
    }:null);
   }finally{raw.fill(0);}
  }
  if(interrupt!==stopRequested)throw Error('unexpected playback disposition');
  await send({type:'playbackSettled',interactionTraceId:turnId,outcome:interrupt?'stopped':'completed',receivedSamples:interrupt?0:samples});
  await pause(0);
  if(releases!==1||completed!==(interrupt?0:1)||errors.length)throw Error('unmatched playback settlement '+JSON.stringify({releases,completed,errors}));
  const records=host.turnReceipts(actor);
  const final=records.find(r=>r.interactionId===turnId&&r.stage==='providerInvoked');
  const settled=records.find(r=>r.interactionId===turnId&&r.stage==='endpointSettled');
  if(!final||final.finalized?.conversationSectionDigest!==sha(request.sections[7].content)||
   final.finalized?.manifestDigest!==sha(JSON.stringify(request.manifest))||settled?.outcome!==(interrupt?'stopped':'completed'))throw Error('incomplete speech trace');
  return {turnId,events,marks,selected,request,spoken,samples,played,final,settled};
 }};
}
