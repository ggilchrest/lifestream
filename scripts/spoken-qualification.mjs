import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {Object3D} from 'three';
import {ConversationOutput} from '../apps/control-web/conversation-output.js';
import {applyPresentationFrame} from '../apps/control-web/presentation-core.js';
import {createRoomQualification} from './room-qualification-host.mjs';

// Real PCM scheduling, settlement and mouth transforms. The device clock,
// buffer sink, inference and spoken words are synthetic, with no hardware.
function present(events,trace){
 const reports=[],ended=[];
 const screen={mouth:new Object3D()};
 const output=new ConversationOutput({onState(){},onComplete(){},onStopped(){}});
 output.socket={readyState:WebSocket.OPEN,send:value=>reports.push(JSON.parse(value))};
 output.audio={state:'running',currentTime:0,destination:{},
  createBuffer(_channels,count,rate){
   const samples=new Float32Array(count);
   return {duration:count/rate,getChannelData:()=>samples};
  },
  createBufferSource:()=>({connect(){},disconnect(){},start(){},stop(){},
    addEventListener(name,cb){if(name==='ended')ended.push(cb);}})
 };
 const render=()=>applyPresentationFrame(screen,{delta:1/60,sample:output.playbackSample(),recheckPlayback:()=>output.playbackSample()});
 output.beginReply(trace);
 try{
  let frame;
  for(const event of events){
   if(!['audio','stopPlayback','response'].includes(event.type))continue;
   output.receive(event);
   if(event.type==='audio'){
    frame=event;
    assert.equal(event.chunk.timing.interactionTraceId,trace);
    assert.equal(event.chunk.timing.segmentId,event.chunk.segmentId);
    const buffer=output.playbackFrames.at(-1);assert.ok(buffer);
    output.audio.currentTime=(buffer.start+buffer.end)/2;
    render();assert.ok(screen.mouth.scale.y>1);
   }
  }
  assert.ok(frame);
  output.audio.currentTime=output.cursor+1;
  for(const complete of ended)complete();
  output.receive(frame); // Retired turn cannot animate or schedule a duplicate.
  render();assert.equal(screen.mouth.scale.y,1);
  assert.equal(output.sources.size,0);assert.equal(output.playbackSample().playing,false);
  const receipts=reports.filter(item=>item.type==='playbackSettled');
  assert.equal(receipts.length,1);return receipts[0];
 }finally{output.stop();}
}

const section=(sections,kind)=>sections.find(s=>s.kind===kind)?.content??'';
export async function qualifySpoken({account,profile}){
 const old='Citrine',updated='Indigo',other='Saffron';
 const preference=name=>'I prefer '+name+' paper for my project notes.';
 const question='How should you prepare paper for my project notes?';
 const prompts=[],speech=[],checks=[];
 const check=(tag,ok)=>{assert.equal(ok,true,tag);checks.push(tag);};
 const room=await createRoomQualification({displayName:profile.name,user:account.operator,
   onPrompt:sections=>prompts.push(sections),
   onSpeech:(delivery,text)=>speech.push({delivery,text}),
   // Only return a preference present in the actual prepared-memory section.
   answer:sections=>{
    const memory=section(sections,'preparedMemory');
    const selected=[old,updated,other].filter(name=>memory.includes(preference(name)));
    assert.ok(selected.length<=1);
    return selected.length?'Use '+selected[0]+' paper.':'I have no saved paper preference.';
   }});
 try{
  const {api,owner,privacy,speak}=room.source;
  const base='/api/admin/v1/assistants/'+owner.assistantId;
  const relation=base+'/relationships/'+(await api(base+'/relationships',{},201)).relationship.relationshipId;
  const add=async name=>{
   const {memory}=await api(base+'/memories',{content:preference(name)},201);
   await api(base+'/memories/'+memory.id+'/lifecycle',{expectedRevision:1,status:'active'});
   return memory;
  };
  const turn=async(words,interrupt=false)=>{
   const before=prompts.length,count=speech.length;
   const result=await speak({words,interrupt,present});
   assert.equal(prompts.length,before+1);assert.equal(speech.length,count+1);
   assert.ok(result.sole&&result.settled&&result.active===1&&result.late===0);
   assert.equal(result.state,interrupt?'interrupted':'completed');
   const prompt=prompts.at(-1),{delivery,text}=speech.at(-1);
   return {result,prompt,delivery,text,memory:section(prompt,'preparedMemory')};
  };
  const first=await turn('Please introduce yourself.');
  check('speech-in',first.result.transcripts===1&&first.prompt.at(-1).content.includes('introduce yourself'));
  check('inference',first.result.inference===1&&section(first.prompt,'corePersona').includes(profile.name));
  check('delivery',!!first.delivery.interactionId&&first.delivery.decisionRevision===1&&first.delivery.urgency==='normal');
  check('speech-out',first.result.samples===4800&&first.result.syntheses===1&&first.result.state==='completed');
  check('presentation',first.result.settled);
  const {result:stop}=await turn('Let me stop here.',true);
  check('interrupt',stop.interrupted&&stop.late===0);
  const initial=await add(old);
  await room.restart();await privacy();
  const recall=await turn(question);
  check('restart-recall',recall.memory.includes(preference(old))&&recall.text.includes(old)&&!question.includes(old));
  const path=base+'/memories/'+initial.id+'/correction';
  const {event}=await api(path,{content:preference(updated)},202);
  const {memory}=await api(path,{applyRevision:event.revision,expectedRevision:2});
  const correction=await turn(question);
  check('correction',correction.text.includes(updated)&&!JSON.stringify(correction.prompt).includes(old));
  const {relationship}=await api(relation);
  await api(relation+'/privacy',{action:'forget-derived-information',expectedRevision:relationship.revision,
    idempotencyKey:randomUUID(),targets:[{kind:'memory',id:memory.id,revision:memory.lifecycle.revision}]});
  await room.restart();await privacy();
  const cleared=await turn(question);
  check('forgetting',cleared.text.includes('no saved')&&![old,updated].some(word=>JSON.stringify(cleared.prompt).includes(word)));
  await add(other);
  assert.ok((await turn(question)).text.includes(other));
  const before=prompts.length;
  const pathToSession='/api/runtime/v1/audience/personal-session';
  const decline=await room.source.chat('We have company.');
  assert.equal(decline.status,200);assert.equal(decline.mixed,true);
  const access=await api(pathToSession);
  assert.equal(access.privateAllowed,false);assert.equal(access.classification,'shared');
  const shared=await speak({words:question,restricted:true});
  const text=await room.source.chat(question);
  assert.equal(text.status,403);assert.equal(text.completed,false);
  assert.equal(prompts.length,before);
  const session=await api('/api/runtime/v1/session-context');
  const reopened=await api(pathToSession,{operation:'unlock',operationId:randomUUID(),declarationId:randomUUID(),
    expectedAudienceRevision:access.revision,expectedPersonalSessionEpoch:access.personalSessionEpoch,
    expectedSessionRevision:session.revision,endpointId:owner.endpointId,expectedEndpointRevision:session.endpoint.configurationRevision});
  assert.equal(reopened.privateAllowed,true);
  check('audience-change',shared.denied&&(await turn(question)).text.includes(other));
  return {checks,turns:prompts.length,restarts:2,lateFrames:stop.late,render:'software-clock',
    oldPreferenceAfterCorrection:false,privateRecallOnShared:false};
 }finally{await room.close();}
}
