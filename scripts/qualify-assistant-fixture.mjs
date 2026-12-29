#!/usr/bin/env node
// Exercise AudioSession and its actual stop/settlement protocol offline. A
// scripted recognition, model, synthesis and endpoint cannot certify audibility.
import {createHash,randomUUID} from "node:crypto";
import {execFileSync} from "node:child_process";
import {arch,cpus,platform,release} from "node:os";
import {fileURLToPath,pathToFileURL} from "node:url";
import {setTimeout as wait} from "node:timers/promises";
import {AudioSession} from "../apps/server/src/runtime/audio.ts";
import {createPreparedTurnBinding} from "../packages/runtime/dist/inference/prompt.js";

const root=fileURLToPath(new URL("../",import.meta.url));
const configuration=Object.freeze({version:"synthetic-audio/1",lookupDelayMs:400,toolDurationMs:1650,inputSamples:4800,outputSamples:480});
const clockId="monotonic.performance";
const textLine=value=>JSON.stringify(value)+"\n";
const frame=(format,sampleCount)=>({format,sampleCount,frameId:randomUUID(),sequence:0,sampleOffset:0,
  dataBase64:Buffer.alloc(sampleCount*2,1).toString("base64")});
const inputFormat={encoding:"pcm_s16le",sampleRateHz:16000,channels:1};

export async function measureSession(kinds, {synthesisOutage=false}={}) {
  const assistantId=randomUUID(),sessionId=randomUUID(),audioInputId=randomUUID(),endpointId=randomUUID();
  const scope={assistantId,sessionId,endpointId,principalId:randomUUID(),relationshipId:null,conversationId:randomUUID()};
  const snapshot={scope,conversation:"[]",sourceRevisions:{runtime:"synthetic-audio",conversation:"empty-v1"}};
  let active,session,accepted=false;
  const send=msg=>session.message(JSON.stringify(msg));
  const mark=name=>{
    if (active && !active.seen.has(name)) {
      active.seen.add(name); active.attempt.milestones.push({name,clockId,reading:performance.now()});
    }
  };
  const socket={readyState:1,close(){accepted=false;},send(raw){
    const msg=JSON.parse(raw);
    if(msg.type==="accepted"){accepted=true;return;}
    if(!active)return;
    const id=msg.interactionTraceId??msg.event?.interactionTraceId;
    if(msg.type==="turnStarted")active.attempt.traceId=id;
    if(id && id!==active.attempt.traceId)throw Error("cross-turn output");
    if(msg.type==="error")active.attempt.outcome="failed";
    if(msg.type==="response"&&msg.event.payload.type==="terminal"){
      if(active.terminal)active.attempt.duplicateOutput++;
      active.terminal=true;active.attempt.outcome=msg.event.payload.state;
    }
    if(msg.type==="acknowledgment"){
      // This endpoint records receipt only, with no audible cue observation.
      if(active.offered)active.attempt.duplicateOutput++;
      mark("tool.offered");active.offered=true;
    }
    if(msg.type==="audio"){
      const {sampleCount,sampleOffset}=msg.chunk.frame;
      if(active.fenced || sampleOffset<active.samples)active.attempt.duplicateOutput++;
      if(sampleOffset>active.samples)active.attempt.playbackGaps++;
      active.samples+=sampleCount;
      mark("playback.accepted");
      if(active.attempt.kind==="barge"&&!active.fenced){
        active.fenced=true;mark("barge.detected");
        active.interrupt=send({type:"interrupt",interactionTraceId:id,reason:"bargeIn"});
      }
    }
    if(msg.type==="stopPlayback" && active.fenced)mark("playback.stop-requested");
  }};
  const deps={
    failureDiagnostic(event){console.error(JSON.stringify({stage:event.stage,code:event.code}));},
    prepare({userInput,submissionId}){
      if(userInput && submissionId!==active.attempt.traceId)throw Error("unbound turn");
      if(userInput)mark("prepared.start");
      const preparedTurnBinding=createPreparedTurnBinding({...snapshot,viewId:randomUUID(),revision:1,invalidationKey:randomUUID()});
      const prepared={assistantId,endpointId,preparedTurnBinding,isCurrent:()=>true,
        conversation:{read:()=>preparedTurnBinding.conversation,remember(){}},
        runtimeSelfContext:{sourceRevision:"synthetic-audio",runtimeStatus:"ready",
          inputModalities:{text:"active",microphone:"activeForSession",visual:"notConfigured"},
          outputModalities:{text:"active",speechGeneration:"healthy",speechDelivery:"notObserved",presentation:"notConfigured"},
          endpointScope:"sessionEndpoint",audienceScope:"authenticatedSession",permissionState:"authenticatedSession",
          limitations:["In-process scripted inputs and output."]}};
      if(active?.attempt.kind==="slowTool")prepared.groundedTurn={
        async start({lookupStarted,lookupSettled,signal}){
          mark("tool.started");lookupStarted();
          await wait(configuration.toolDurationMs,undefined,{signal});
          mark("tool.result");lookupSettled();return null;
        }
      };
      if(userInput)mark("prepared.end");
      return prepared;
    },
    acknowledgmentPolicy:{mode:"lookup-only",lookupThresholdMs:configuration.lookupDelayMs},
    acknowledgment:()=>({clipIds:["test-only"]}),
    outputLease:()=>{const turn=active;return {current:()=>turn===active,release(){turn.releases++;}};},
    stt:{async *transcribe(_request,frames){
      mark("stt.request");
      let captured=0;
      for await(const item of frames)if(item.type==="frame")captured+=item.frame.sampleCount;
      if(captured!==configuration.inputSamples)throw Error("unexpected input length");
      mark("stt.partial");
      yield {kind:"data",payload:{type:"partial",text:"Describe"}};
      mark("stt.commit");yield {kind:"data",payload:{type:"committed",text:"Describe the sample."}};
      yield {kind:"terminal",outcome:"succeeded"};
    }},
    inference:{async *generate(request){
      if(request.scope.interactionId!==active.attempt.traceId)throw Error("wrong inference scope");
      mark("inference.request");mark("inference.first-token");
      yield {kind:"text",text:textLine({version:"voice-response/1"})};
      mark("inference.first-useful-token");
      yield {kind:"text",text:textLine({channel:"speech",text:"Here is a short synthetic reply."})};
      yield {kind:"done"};
    }},
    tts:{async *synthesize(request){
      if(request.delivery.interactionId!==active.attempt.traceId)throw Error("wrong synthesis scope");
      mark("segment.first");mark("tts.request");
      if(synthesisOutage){yield {kind:"terminal",outcome:"failed"};return;}
      const output=frame(request.format,configuration.outputSamples);
      mark("tts.first-audio");
      yield {kind:"data",segmentId:request.segmentId,frame:output};
      yield {kind:"terminal",outcome:"succeeded"};
    }}
  };
  session=new AudioSession(socket,deps,sessionId);
  const attempts=[];
  try {
    await send({type:"start",request:{schemaVersion:"1.0.0",requestId:randomUUID(),correlationId:randomUUID(),
      assistantId,sessionId,endpointId,expectedSessionRevision:1,audioInputId,format:inputFormat}});
    for(const kind of kinds){
      const attempt={traceId:randomUUID(),temperature:attempts.length?"warm":"cold",kind,outcome:"censored",
        droppedSpeech:0,playbackGaps:0,duplicateOutput:0,milestones:[]};
      attempts.push(attempt);active={attempt,seen:new Set(),samples:0,releases:0};
      try{
        if(accepted)await send({type:"frame",audioInputId,frame:frame(inputFormat,configuration.inputSamples)});
        mark("turn.commit");
        if(!accepted)throw Error("session unavailable");
        await send({type:"commitTurn",audioInputId,nextSequence:1,sampleCount:configuration.inputSamples});
        await active.interrupt;
        if(active.samples){
          await send({type:"playbackSettled",interactionTraceId:attempt.traceId,
            outcome:active.fenced?"stopped":"completed",receivedSamples:active.samples});
          await wait(0);
          if(active.releases!==1)attempt.outcome="failed";
        }else attempt.droppedSpeech++;
        if(kind==="slowTool"&&!active.offered)attempt.outcome="failed";
      }catch{attempt.outcome="failed";}
      finally{mark("turn.commit");mark("turn.end");}
    }
  }finally{session.close();}
  return attempts;
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const git=(...args)=>execFileSync("git",args,{cwd:root,encoding:"utf8"}).trim();
  if(git("status","--porcelain"))throw Error("use a clean checkout for a revision-bound run");
  const sourceRevision=git("rev-parse","HEAD");
  const attempts=await measureSession(["ordinary",...Array.from({length:20},()=>["ordinary","barge","slowTool"]).flat()]);
  if(sourceRevision!==git("rev-parse","HEAD")||git("status","--porcelain"))throw Error("source changed during measurement");
  const environment={sourceRevision,configurationDigest:createHash("sha256").update(JSON.stringify(configuration)).digest("hex"),
    hardware:arch()+" "+cpus()[0].model,os:platform()+" "+release(),powerMode:"host default, uncontrolled",
    network:"in process",audioFormat:"PCM16 mono 16 kHz in, 48 kHz out",providerRevision:configuration.version,
    providerLocation:"local",provider:"scripted",endpoint:"simulated",renderer:"absent",concurrency:1,attempts:attempts.length};
  console.log(JSON.stringify({schema:"assistant-timing/1",environment,attempts},null,2));
}
