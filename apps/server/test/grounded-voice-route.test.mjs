import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash,randomUUID} from 'node:crypto';
import {AudioSession} from '../src/runtime/audio.ts';
import {createGroundedResearchPort} from '../src/runtime/grounded-research.ts';

const hash=s=>createHash('sha256').update(s).digest('hex');
const opening='Cloud joins Avalanche in the synthetic fixture.';
const ending='In this synthetic story fixture, the party defeats Sephiroth at the end.';
const invented='Sephiroth sacrifices himself to save a moogle village.';
const paraphrase='Sephiroth gives his life to protect the village of moogles.';
const topic={topicRef:'fixture-game',edition:'1997',publicTerms:'Final Fantasy 7',aliases:['FF7'],fixedEdition:true};
const passage={sourceId:'fixture',sourceRevisionId:'r1',sourceFamily:'fixture',title:'Synthetic test material',canonicalUrl:'https://example.invalid/source',locator:'story',edition:'1997',text:opening+' '+ending,digest:hash(opening+' '+ending),spoilerClass:'full',rights:{policyRef:'fixture-policy',use:'passages',retain:'none'}};
const id=text=>hash(JSON.stringify([passage.sourceRevisionId,passage.locator,text]));
const frame=(sampleRateHz)=>({frameId:randomUUID(),sequence:0,format:{encoding:'pcm_s16le',sampleRateHz,channels:1},sampleOffset:0,sampleCount:4800,dataBase64:Buffer.alloc(9600,6).toString('base64')});
const delay=(ms,signal)=>new Promise(resolve=>{if(signal.aborted)return resolve();const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve();};const timer=setTimeout(done,ms);signal.addEventListener('abort',done,{once:true});});

for(const mode of ['cold','omittedEnding','plausible','stale','cancel','referent','rubberstamp','lateRubberstamp','lateBudget'])test('recognized grounded voice: '+mode,{timeout:10000},async t=>{
  const sessionId=randomUUID(),assistantId=randomUUID(),endpointId=randomUUID(),audioInputId=randomUUID();
  const text=mode==='referent'?'What happened to it?':'Summarize the plot from Final Fantasy 7.';
  const events=[],history=[],observations=[],spoken=[],timeline=[],queries=[];
  const mark=kind=>timeline.push({kind,ms:performance.now()});
  let authority=true,checks=0,rawCalls=0;
  const provider={async *generate(request,context){
    const policy=request.sections.find(s=>s.kind==='policy').content;
    if(policy.includes('Make a factual answer outline')){
      const proposed=JSON.stringify(mode==='omittedEnding'?[{index:0,text:opening,quote:opening}]:[{index:0,text:opening,quote:opening},{index:0,text:invented,quote:opening},{index:0,text:paraphrase,quote:ending},{index:0,text:ending,quote:ending}]);
      const cut=proposed.indexOf(invented)+17;for(const part of [proposed.slice(0,cut),proposed.slice(cut,cut+19),proposed.slice(cut+19)])yield {kind:'text',text:part};
    }else if(policy.includes('Independently assess entailment')){
      checks++;mark('check-'+checks+'-start');if(checks===2)await delay(mode==='lateBudget'?10000:200,context.signal);
      const data=JSON.parse(request.sections.find(s=>s.kind==='userInput').content);
      const rubberstamp=mode==='rubberstamp'||mode==='lateRubberstamp'&&checks===2;
      const accepted=data.candidates.filter(c=>rubberstamp|| (mode==='plausible'?!c.text.includes('marker-'):[opening,ending].includes(c.text))).map(c=>c.id);
      yield {kind:'text',text:JSON.stringify({accepted,complete:data.finalGroup})};mark('check-'+checks+'-end');
    }else {
      rawCalls++;yield {kind:'text',text:invented};
    }
    yield {kind:'done'};
  }};
  const groundedTurn=createGroundedResearchPort({topics:[topic],provider,scope:{assistantId,sessionId},authority:()=>({scopeKey:'synthetic',policyRevision:'r1',mode:'approvedTopics',approvedTopics:[topic.topicRef],spoilerBoundary:'full',current:()=>authority,admits:()=>authority}),
    lookup:async(selected,_authority,input)=>{queries.push(selected.publicTerms);input.lookupStarted?.();mark('lookup-start');try{await delay(mode==='referent'?10:530,input.signal);return mode==='omittedEnding'?{passages:[passage],gap:'internal adapter diagnostic count=999'}:[passage];}finally{mark('lookup-settled');input.lookupSettled?.();}}});
  const conversation={read:()=>mode==='referent'?JSON.stringify([{role:'user',text:'Summarize the plot from Final Fantasy 7.'}]):'[]',remember:value=>history.push(value),observe:value=>observations.push(value)};
  const stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text}};yield {kind:'terminal',outcome:'succeeded'};}};
  const tts={async *synthesize(request){spoken.push(request.text);yield {kind:'data',segmentId:request.segmentId,frame:frame(48000)};yield {kind:'terminal',outcome:'succeeded'};}};
  const socket={readyState:1,send(raw){const e=JSON.parse(raw);events.push(e);mark(e.type);if(e.type==='acknowledgment'&&mode==='cancel')setImmediate(()=>void session.message(JSON.stringify({type:'interrupt',interactionTraceId:e.interactionTraceId,reason:'synthetic interrupt'})));if(e.type==='audio'&&mode==='stale'){authority=false;session.invalidateIfStale();}},close(){}};
  const session=new AudioSession(socket,{stt,inference:provider,tts,outputLease:()=>({current:()=>true,release(){}}),
    acknowledgment:()=>({revision:1,binding:'synthetic',clipIds:['clip']}),
    prepare:({endpointId})=>({assistantId,endpointId,isCurrent:()=>true,groundedTurn:mode==='lateBudget'?{start:input=>groundedTurn.start({...input,deadlineAt:new Date(Date.now()+2300).toISOString()})}:groundedTurn,conversation,runtimeSelfContext:{sourceRevision:'fixture',runtimeStatus:'ready',inputModalities:{text:'active',microphone:'activeForSession',visual:'activeForSession'},outputModalities:{text:'active',speechGeneration:'healthy',speechDelivery:'notObserved',presentation:'notConfigured'},endpointScope:'sessionEndpoint',audienceScope:'authenticatedSession',permissionState:'authenticatedSession',limitations:[]}})},sessionId);
  t.after(()=>session.close());
  await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId,audioInputId,format:frame(16000).format,continuationMode:'ordered-v1'}}));
  await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(16000)}));
  await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));
  const wire=events.filter(e=>e.event?.payload.type==='textDelta').map(e=>e.event.payload.text).join('');
  for(const value of [wire,JSON.stringify(history),JSON.stringify(observations),spoken.join(' ')]){assert.ok(!value.includes(invented));assert.ok(!value.includes(paraphrase));assert.ok(!value.includes('marker-'));assert.ok(!value.includes('internal adapter diagnostic'));if(mode==='lateBudget')assert.ok(!value.includes(ending));}
  assert.equal(rawCalls,0);assert.deepEqual(queries,['Final Fantasy 7']);
  assert.equal(events.filter(e=>e.type==='acknowledgment').length,mode==='referent'?0:1);
  if(mode==='cold'||mode==='referent'||mode==='plausible'||mode==='omittedEnding'){
    assert.ok(wire.startsWith(opening+'\n\n'+ending));assert.equal(spoken.join(' '),wire.replace(/\s+/gu,' ').trim());assert.equal(checks,2);
    assert.equal(events.filter(e=>e.type==='groundedCitation').length,2);
    assert.equal(events.findLast(e=>e.event?.payload.type==='terminal')?.event.payload.state,'completed');
    const at=kind=>timeline.find(e=>e.kind===kind)?.ms;assert.ok(at('audio')<at('check-2-end'),'opening PCM before later verifier completes');
  }else if(mode==='lateBudget'){
    assert.ok(wire.startsWith(opening));assert.ok(!wire.includes(ending));assert.match(wire,/ran out of verification time/);
    assert.equal(spoken.join(' '),wire.replace(/\s+/gu,' ').trim());assert.equal(checks,2);
    assert.equal(events.findLast(e=>e.event?.payload.type==='terminal')?.event.payload.state,'completed');
  }else if(mode==='stale'){
    assert.equal(wire,opening);assert.equal(spoken.join(' '),opening);assert.equal(events.filter(e=>e.type==='audio').length,1);
    assert.notEqual(events.findLast(e=>e.event?.payload.type==='terminal')?.event.payload.state,'completed');
  }else if(mode==='rubberstamp'||mode==='lateRubberstamp'){
    assert.match(wire,/could not reliably verify/);assert.ok(!wire.includes(ending));assert.equal(spoken.join(' '),wire.replace(/\s+/gu,' ').trim());
    if(mode==='rubberstamp'){assert.ok(!wire.includes(opening));assert.equal(checks,1);assert.equal(events.filter(e=>e.type==='groundedCitation').length,0);}
    else{assert.ok(wire.startsWith(opening));assert.equal(checks,2);assert.equal(events.filter(e=>e.type==='groundedCitation').length,1);}
  }else{assert.equal(wire,'');assert.equal(spoken.length,0);assert.equal(checks,0);}
  const origin=timeline.find(e=>e.kind==='lookup-start').ms;console.info(JSON.stringify({fixture:'shared-grounded-voice',mode,events:timeline.filter(e=>['lookup-start','lookup-settled','acknowledgment','acknowledgmentRetired','check-1-start','check-1-end','check-2-start','check-2-end','audio'].includes(e.kind)).map(e=>({kind:e.kind,relativeMs:Math.round((e.ms-origin)*10)/10}))}));
});
test('recognized temporal voice reserves dated evidence before undated selector choices', {timeout:10000},async t=>{
  const sessionId=randomUUID(),assistantId=randomUUID(),endpointId=randomUUID(),audioInputId=randomUUID(),year=new Date().getUTCFullYear();
  const civic={topicRef:'voice-period',edition:'current',publicTerms:'Synthetic Assembly',aliases:[],jurisdiction:'Synthetic Assembly'};
  const undated=Array.from({length:14},(_,i)=>'The archive holds undated register '+(i+1)+'.');
  const old='On 1 January '+(year-1)+' the council adopted an obsolete measure.';
  const facts=['On 1 January '+year+' Councilor Rowan published his budget.','On 1 January '+year+' the assembly reopened the library.','On 1 January '+year+' the council adopted the record policy.'];
  const context='His committee approved the budget that day.';
  const text=[...undated,old,facts[0]+' '+context,...facts.slice(1)].join('\n\n'),source={...passage,edition:civic.edition,text,digest:hash(text),rights:{...passage.rights,retain:'passages'},retrievedAt:new Date().toISOString()};
  const events=[],history=[],observations=[],spoken=[],saved=[];let calls=0,reads=0;
  const provider={async *generate(request){
    calls++;const policy=request.sections.find(s=>s.kind==='policy').content,data=JSON.parse(request.sections.find(s=>s.kind==='userInput').content);
    const value=policy.includes('Make a factual answer outline')?data.passages[0].units.slice(0,12).map(u=>u.id):{accepted:data.candidates.filter(c=>!c.text.includes('marker-')).map(c=>c.id),complete:data.finalGroup};
    yield {kind:'text',text:JSON.stringify(value)};yield {kind:'done'};
  }};
  const groundedTurn=createGroundedResearchPort({topics:[civic],provider,scope:{assistantId,sessionId},authority:()=>({scopeKey:'fixture',policyRevision:'r1',mode:'approvedTopics',approvedTopics:[civic.topicRef],spoilerBoundary:'full',current:()=>true,admits:()=>true}),lookup:async()=>{reads++;return [source];},saveChecked:(_t,_a,_i,claims)=>{saved.push(...claims.map(c=>c.clause));}});
  const stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'What political events happened this year in Synthetic Assembly?'}};yield {kind:'terminal',outcome:'succeeded'};}};
  const tts={async *synthesize(request){spoken.push(request.text);yield {kind:'data',segmentId:request.segmentId,frame:frame(48000)};yield {kind:'terminal',outcome:'succeeded'};}};
  const socket={readyState:1,send(raw){events.push(JSON.parse(raw));},close(){}};
  const conversation={read:()=>'[]',remember:value=>history.push(value),observe:value=>observations.push(value)};
  const session=new AudioSession(socket,{stt,inference:provider,tts,outputLease:()=>({current:()=>true,release(){}}),prepare:({endpointId})=>({assistantId,endpointId,isCurrent:()=>true,groundedTurn,conversation,runtimeSelfContext:{sourceRevision:'fixture',runtimeStatus:'ready',inputModalities:{text:'active',microphone:'activeForSession',visual:'inactive'},outputModalities:{text:'active',speechGeneration:'healthy',speechDelivery:'notObserved',presentation:'notConfigured'},endpointScope:'sessionEndpoint',audienceScope:'authenticatedSession',permissionState:'authenticatedSession',limitations:[]}})},sessionId);
  t.after(()=>session.close());
  await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId,audioInputId,format:frame(16000).format,continuationMode:'ordered-v1'}}));
  await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(16000)}));
  await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));
  const wire=events.filter(e=>e.event?.payload.type==='textDelta').map(e=>e.event.payload.text).join('');
  for(const value of [wire,spoken.join(' '),JSON.stringify({history,observations,saved})]){
    for(const fact of facts)assert.ok(value.includes(fact),value);
    assert.ok(value.includes(context));assert.ok(!value.includes(old)&&!undated.some(u=>value.includes(u)));
  }
  assert.equal(events.findLast(e=>e.event?.payload.type==='terminal')?.event.payload.state,'completed');
  assert.equal(reads,1);assert.ok(calls<=5);assert.ok(saved.every(c=>c.fact.effectiveFrom===Date.UTC(year,0,1)));
});
