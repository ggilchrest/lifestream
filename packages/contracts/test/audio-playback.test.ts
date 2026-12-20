import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {createContractValidator} from '../src/validator.ts';
test('audio playback settlement has a closed trace-bound bounded contract',()=>{
 const validator=createContractValidator(),id='https://lifestream.dev/contracts/runtime-api/1.0.0#/$defs/AudioClientMessage';
 const value={type:'playbackSettled',interactionTraceId:randomUUID(),outcome:'completed',receivedSamples:4800};
 assert.equal(validator.validate(id,value).valid,true);assert.equal(validator.validate(id,{...value,outcome:'stopped',receivedSamples:0}).valid,true);
 for(const patch of [{receivedSamples:-1},{receivedSamples:8640001},{receivedSamples:1.2},{receivedSamples:'4800'},{interactionTraceId:'foreign'},{outcome:'heard'},{heardByHuman:true}])assert.equal(validator.validate(id,{...value,...patch}).valid,false);
});

test('ordered local transcript negotiation, zero accounting and ordered receipts are closed',()=>{
 const validator=createContractValidator(),base='https://lifestream.dev/contracts/runtime-api/1.0.0#/$defs/',audioInputId=randomUUID(),interactionTraceId=randomUUID();
 const valid=(kind:string,value:unknown)=>validator.validate(base+kind,value).valid;
 const request={schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId:randomUUID(),endpointId:randomUUID(),expectedSessionRevision:1,audioInputId,format:{encoding:'pcm_s16le',channels:1,sampleRateHz:16000},continuationMode:'ordered-v1',localTranscription:true};
 assert.ok(valid('AudioClientMessage',{type:'start',request}));assert.equal(valid('AudioClientMessage',{type:'start',request:{...request,localTranscription:false}}),false);
 assert.ok(valid('AudioClientMessage',{type:'continueInput',audioInputId,afterCommitSequence:0}));
 const commit={type:'commitTurn',audioInputId,nextSequence:0,sampleCount:0,localTranscript:'Synthetic local utterance'};
 assert.ok(valid('AudioClientMessage',commit));for(const patch of [{nextSequence:1},{sampleCount:1},{localTranscript:''},{localTranscript:null}])assert.equal(valid('AudioClientMessage',{...commit,...patch}),false);
 const accepted={type:'accepted',audioInputId,identity:{assistantId:randomUUID(),environmentId:randomUUID(),conversationId:randomUUID(),sessionId:request.sessionId,endpointId:request.endpointId,interactionTraceId},continuationMode:'ordered-v1',inputCapacity:3,localTranscription:true};
 assert.ok(valid('AudioServerMessage',accepted));assert.equal(valid('AudioServerMessage',{...accepted,inputCapacity:4}),false);
 for(const reply of [{type:'inputQueued',audioInputId,inputSequence:1,availableInputs:2},{type:'inputContinued',audioInputId,afterCommitSequence:0},{type:'inputBackpressure',audioInputId,afterCommitSequence:1,availableInputs:0},{type:'turnStarted',interactionTraceId,inputSequence:1},{type:'transcript',interactionTraceId,inputSequence:1,transcriptRevision:1,state:'committed',text:'Synthetic local utterance'},{type:'inputSettled',audioInputId,inputSequence:1,transcriptCommitted:true,availableInputs:3}])assert.ok(valid('AudioServerMessage',reply),JSON.stringify(reply));
 assert.equal(valid('AudioServerMessage',{type:'transcript',interactionTraceId,inputSequence:1,transcriptRevision:2,state:'committed',text:'Synthetic local utterance'}),false);
});
