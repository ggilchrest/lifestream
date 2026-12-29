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
const passage={sourceId:'fixture',sourceRevisionId:'r1',sourceFamily:'fixture',title:'Synthetic test material',canonicalUrl:'https://example.invalid/source',locator:'story',edition:'1997',text:opening+' '+ending,digest:hash(opening+' '+ending),spoilerClass:'full',rights:{policyRef:'fixture-policy',use:'passages',retain:'none',render:'exactFixture'}};
const id=text=>hash(JSON.stringify([passage.sourceRevisionId,passage.locator,text]));
const frame=(sampleRateHz)=>({frameId:randomUUID(),sequence:0,format:{encoding:'pcm_s16le',sampleRateHz,channels:1},sampleOffset:0,sampleCount:4800,dataBase64:Buffer.alloc(9600,6).toString('base64')});
const delay=(ms,signal)=>new Promise(resolve=>{if(signal.aborted)return resolve();const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve();};const timer=setTimeout(done,ms);signal.addEventListener('abort',done,{once:true});});

for(const mode of ['cold','omittedEnding','plausible','stale','cancel','referent','rubberstamp','lateRubberstamp','duplicateLater','lateBudget'])test('recognized grounded voice: '+mode,{timeout:10000},async t=>{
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
      assert.equal(data.candidates.filter(c=>c.text.includes('marker-')).length,2);
      if(mode==='duplicateLater'&&checks===2)accepted.push(accepted[0]);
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
  }else if(mode==='rubberstamp'||mode==='lateRubberstamp'||mode==='duplicateLater'){
    if(mode==='duplicateLater'){
      for(const value of [JSON.stringify(history),JSON.stringify(observations),spoken.join(' ')])assert.ok(!value.includes(ending));
    }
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
  const text=[...undated,old,facts[0]+' '+context,...facts.slice(1)].join('\n\n'),source={...passage,edition:civic.edition,text,digest:hash(text),rights:{...passage.rights,retain:'passages',render:'exactFixture'},retrievedAt:new Date().toISOString()};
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

// Source-declared year and day headings, not the question or clock, establish the event scope.
test('recognized voice releases only separately checked year-scoped paraphrases', {timeout:10000},async t=>{
  const sessionId=randomUUID(),assistantId=randomUUID(),endpointId=randomUUID(),audioInputId=randomUUID(),year=new Date().getUTCFullYear();
  const civic={topicRef:'fixture-river',edition:'current',publicTerms:'River Council',aliases:[],jurisdiction:'River Council'};
  const first='The clerk opened the hall.';
  const second='Mira approved the timetable.';
  const old='The previous council rejected the bridge proposal.';
  const orphan='She then dismissed the clerk.';
  const body=['=== January 1 ===',first,'=== January 2 ===',second,'=== '+(year-1)+' ===','==== January 3 ====',old,'=== January 4 ===',orphan].join('\n\n');
  const source={...passage,title:year+' River Council chronology',locator:'Events',edition:civic.edition,text:body,digest:hash(body),rights:{policyRef:'fixture-derived',use:'passages',retain:'none'},retrievedAt:new Date().toISOString()};
  const renderings=new Map([[first,year+'-01-01: The opening of the hall was by the clerk.'],[second,year+'-01-02: Approval of the timetable came from Mira.']]);
  const events=[],history=[],spoken=[];let calls=0;
  const provider={async *generate(request){
    calls++;const policy=request.sections.find(s=>s.kind==='policy').content,data=JSON.parse(request.sections.find(s=>s.kind==='userInput').content);let result;
    if((policy.includes('Paraphrase the supplied ordered groups')||policy.includes('Select relevant supplied ordered groups'))){assert.equal(data.groups.length,2);result=data.groups.map(g=>({id:g.id,text:renderings.get(g.quote)}));}
    else if(policy.includes('Independently assess entailment')){result={accepted:data.candidates.filter(c=>renderings.get(c.quote)===c.text).map(c=>c.id),complete:data.finalGroup};}
    else assert.fail('Unexpected inference');yield {kind:'text',text:JSON.stringify(result)};yield {kind:'done'};
  }};
  const {ResearchLibrary}=await import('@lifestream/storage-sqlite');
  const scope={assistantId,userId:randomUUID(),relationshipId:randomUUID(),deploymentId:randomUUID()};
  const {semanticFixture}=await import('./grounded-derived-typed-fixture.mjs');
  const groundedTurn=createGroundedResearchPort({semanticVerifier:semanticFixture(pair=>renderings.get(pair.quote)===pair.statement),topics:[civic],provider,scope:{assistantId,sessionId},authority:()=>({scopeKey:'fixture',policyRevision:'r1',mode:'approvedTopics',approvedTopics:[civic.topicRef],spoilerBoundary:'full',current:()=>true,admits:()=>true,sourceLineage:(edition,quote)=>({version:1,digests:ResearchLibrary.statementIdentityDigests(scope,edition,quote)})}),lookup:async()=>[source]});
  const stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'What political events happened this year in River Council?'}};yield {kind:'terminal',outcome:'succeeded'};}};
  const tts={async *synthesize(request){spoken.push(request.text);yield {kind:'data',segmentId:request.segmentId,frame:frame(48000)};yield {kind:'terminal',outcome:'succeeded'};}};
  const socket={readyState:1,send(raw){events.push(JSON.parse(raw));},close(){}};
  const conversation={read:()=>'[]',remember:value=>history.push(value),observe:()=>{}};
  const session=new AudioSession(socket,{stt,inference:provider,tts,outputLease:()=>({current:()=>true,release(){}}),prepare:({endpointId})=>({assistantId,endpointId,isCurrent:()=>true,groundedTurn,conversation,runtimeSelfContext:{sourceRevision:'fixture',runtimeStatus:'ready',inputModalities:{text:'active',microphone:'activeForSession',visual:'inactive'},outputModalities:{text:'active',speechGeneration:'healthy',speechDelivery:'notObserved',presentation:'notConfigured'},endpointScope:'sessionEndpoint',audienceScope:'authenticatedSession',permissionState:'authenticatedSession',limitations:[]}})},sessionId);
  t.after(()=>session.close());
  await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId,audioInputId,format:frame(16000).format,continuationMode:'ordered-v1'}}));
  await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(16000)}));await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));
  const wire=events.filter(e=>e.event?.payload.type==='textDelta').map(e=>e.event.payload.text).join('');
  for(const rendering of renderings.values()){assert.ok(wire.includes(rendering),wire);assert.ok(JSON.stringify(history).includes(rendering));}
  for(const original of [first,second,old,orphan])assert.ok(!wire.includes(original));
  assert.equal(spoken.join(' '),wire.replace(/\s+/gu,' ').trim());assert.equal(calls,3);assert.equal(events.filter(e=>e.type==='groundedCitation').length,2);assert.equal(events.findLast(e=>e.event?.payload.type==='terminal')?.event.payload.state,'completed');
});

for(const mode of ['valid','copy','incorrect','empty','actor','cause','number','qualifier','invented','minimalActor'])test('recognized voice checks faithful multi-paragraph derived rendering: '+mode, {timeout:10000},async t=>{
  const sessionId=randomUUID(),assistantId=randomUUID(),endpointId=randomUUID(),audioInputId=randomUUID(),year=new Date().getUTCFullYear();
  const {pairs,paragraphSource,faithful,mistakes,mistakenRendering}=await import('./grounded-derived-typed-fixture.mjs');
  const civic={topicRef:'fixture-theater',edition:'first',publicTerms:'Copper Theater',aliases:[],fixedEdition:true};
  const trial=mode==='minimalActor'?'actor':mode;const body=mode==='minimalActor'?[pairs[2][0],pairs[0][0]].join('\n\n'):paragraphSource;
  const source={...passage,title:'Copper Theater',locator:'Story',edition:civic.edition,text:body,digest:hash(body),rights:{policyRef:'fixture-derived',use:'passages',retain:'none'},retrievedAt:new Date().toISOString()};
  const events=[],history=[],spoken=[];let calls=0,checks=0,multi=0,multiChecks=0,badOffered=0;
  const provider={async *generate(request){
    calls++;const policy=request.sections.find(s=>s.kind==='policy').content,data=JSON.parse(request.sections.find(s=>s.kind==='userInput').content);let result;
    if((policy.includes('Paraphrase the supplied ordered groups')||policy.includes('Select relevant supplied ordered groups'))){multi=data.groups.filter(g=>g.quote.includes('\n\n')).length;result=mode==='empty'?[]:mode==='valid'&&policy.includes('Select relevant supplied ordered groups')?data.groups.filter(g=>g.renderable).map(g=>({id:g.id})):data.groups.map(g=>({id:g.id,text:mode==='copy'?g.quote.replace(/\s+/gu,' '):mistakenRendering(trial,g.quote)+(mode==='incorrect'?' Ada purchased a bicycle.':'')}));}
    else if(policy.includes('Independently assess entailment')){checks++;if(mistakes[trial])badOffered+=data.candidates.filter(c=>c.text.toLowerCase().includes(mistakes[trial][1].toLowerCase())).length;multiChecks+=data.candidates.filter(c=>c.quote.includes('\n\n')&&c.text===faithful(c.quote)+(mode==='incorrect'?' Ada purchased a bicycle.':'')).length;result={accepted:data.candidates.filter(c=>mistakes[trial]?mistakenRendering(trial,c.quote)===c.text:faithful(c.quote)===c.text).map(c=>c.id),complete:data.finalGroup};}
    else assert.fail('Unexpected inference');yield {kind:'text',text:JSON.stringify(result)};yield {kind:'done'};
  }};
  const {ResearchLibrary}=await import('@lifestream/storage-sqlite');
  const scope={assistantId,userId:randomUUID(),relationshipId:randomUUID(),deploymentId:randomUUID()};
  const {semanticFixture}=await import('./grounded-derived-typed-fixture.mjs');
  const groundedTurn=createGroundedResearchPort({semanticVerifier:semanticFixture(pair=>faithful(pair.quote)===pair.statement),topics:[civic],provider,scope:{assistantId,sessionId},authority:()=>({scopeKey:'fixture',policyRevision:'r1',mode:'approvedTopics',approvedTopics:[civic.topicRef],spoilerBoundary:'full',current:()=>true,admits:()=>true,sourceLineage:(edition,quote)=>({version:1,digests:ResearchLibrary.statementIdentityDigests(scope,edition,quote)})}),lookup:async()=>[source]});
  const stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'Summarize the story of Copper Theater.'}};yield {kind:'terminal',outcome:'succeeded'};}};
  const tts={async *synthesize(request){spoken.push(request.text);yield {kind:'data',segmentId:request.segmentId,frame:frame(48000)};yield {kind:'terminal',outcome:'succeeded'};}};
  const socket={readyState:1,send(raw){events.push(JSON.parse(raw));},close(){}};
  const conversation={read:()=>'[]',remember:value=>history.push(value),observe:()=>{}};
  const session=new AudioSession(socket,{stt,inference:provider,tts,outputLease:()=>({current:()=>true,release(){}}),prepare:({endpointId})=>({assistantId,endpointId,isCurrent:()=>true,groundedTurn,conversation,runtimeSelfContext:{sourceRevision:'fixture',runtimeStatus:'ready',inputModalities:{text:'active',microphone:'activeForSession',visual:'inactive'},outputModalities:{text:'active',speechGeneration:'healthy',speechDelivery:'notObserved',presentation:'notConfigured'},endpointScope:'sessionEndpoint',audienceScope:'authenticatedSession',permissionState:'authenticatedSession',limitations:[]}})},sessionId);
  t.after(()=>session.close());
  await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId,audioInputId,format:frame(16000).format,continuationMode:'ordered-v1'}}));
  await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(16000)}));await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));
  const wire=events.filter(e=>e.event?.payload.type==='textDelta').map(e=>e.event.payload.text).join('');
  for(const [original,rendering] of pairs){if(!mistakes[trial]){assert.equal(wire.includes(rendering),mode==='valid',wire);assert.equal(JSON.stringify(history).includes(rendering),mode==='valid');}assert.ok(!wire.includes(original));}
  assert.ok(!wire.includes('purchased a bicycle'));if(mode!=='minimalActor')assert.ok(multi>0);if(mistakes[trial]){assert.ok(badOffered>0);assert.ok(checks>0&&checks<=4);assert.ok(pairs.some(p=>wire.includes(p[1])));for(const value of [wire,spoken.join(' '),JSON.stringify(history)])assert.ok(!value.toLowerCase().includes(mistakes[trial][1].toLowerCase()));}else if(mode==='valid')assert.ok(checks>0&&checks<=4&&multiChecks>0);else{assert.ok(checks<=4);assert.match(wire,/lacked permitted rendered wording|did not pass independent verification/);}assert.equal(calls,checks+1);assert.equal(spoken.join(' '),wire.replace(/\s+/gu,' ').trim());assert.equal(events.findLast(e=>e.event?.payload.type==='terminal')?.event.payload.state,'completed');
});

for(const mode of ['valid','ambiguous','overlength','revoked','missing','lateRevoked'])test('recognized voice contextual adjacent referent: '+mode,{timeout:10000},async t=>{
 const {contextualSource,contextualOpening,contextualReference,contextualEnding,contextualAmbiguous,contextualRenderings,contextualProposal,contextualRendering,contextualVerifier}=await import('./grounded-contextual-fixture.mjs');
 const sessionId=randomUUID(),assistantId=randomUUID(),endpointId=randomUUID(),audioInputId=randomUUID();
 const civic={topicRef:'fixture-roof',edition:'first',publicTerms:'Roof Workshop',aliases:[],fixedEdition:true};
 const body=mode==='ambiguous'?contextualSource.replace(contextualOpening,contextualAmbiguous):mode==='missing'?[contextualReference,contextualEnding].join(' '):contextualSource;
 const source={...passage,title:'Roof Workshop',locator:'Story',edition:'first',text:body,digest:hash(body),rights:{policyRef:'fixture-derived',use:'passages',retain:'none'}};
 const events=[],history=[],spoken=[],batches=[];let calls=0,checks=0,alive=true,staleTTS=0,staleHistory=0;
 const provider={async *generate(request){calls++;const policy=request.sections.find(s=>s.kind==='policy').content,data=JSON.parse(request.sections.find(s=>s.kind==='userInput').content);let result;
 if(policy.includes('Paraphrase the supplied ordered groups'))result=data.groups.flatMap(g=>{const text=contextualProposal(g);return text?[{id:g.id,text}]:[];});
 else if(policy.includes('Independently assess entailment')){checks++;result={accepted:data.candidates.filter(c=>contextualRendering(c.quote)===c.text).map(c=>c.id),complete:data.finalGroup};}else assert.fail(policy);yield {kind:'text',text:JSON.stringify(result)};yield {kind:'done'};}};
 const fixtureVerifier=contextualVerifier(mode,r=>batches.push(r));
 const verifier=mode==='lateRevoked'?{...fixtureVerifier,current:()=>alive,async verify(request){const result=await fixtureVerifier.verify(request);if(batches.length===2)alive=false;return result;}}:fixtureVerifier;
 const groundedTurn=createGroundedResearchPort({semanticVerifier:verifier,topics:[civic],provider,scope:{assistantId,sessionId},authority:()=>({scopeKey:'fixture',policyRevision:'r1',mode:'approvedTopics',approvedTopics:[civic.topicRef],spoilerBoundary:'full',current:()=>true,admits:()=>true,sourceLineage:(_edition,quote)=>({version:1,digests:[hash(quote)]})}),lookup:async()=>[source]});
 const stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'Summarize the story of Roof Workshop.'}};yield {kind:'terminal',outcome:'succeeded'};}};
 const tts={async *synthesize(request){if(!alive)staleTTS++;spoken.push(request.text);yield {kind:'data',segmentId:request.segmentId,frame:frame(48000)};yield {kind:'terminal',outcome:'succeeded'};}};
 const socket={readyState:1,send(raw){events.push(JSON.parse(raw));},close(){}};
 const conversation={read:()=>'[]',remember:value=>{if(!alive&&value.role==='assistant')staleHistory++;history.push(value);},observe:()=>{}};
 const session=new AudioSession(socket,{stt,inference:provider,tts,outputLease:()=>({current:()=>true,release(){}}),prepare:({endpointId})=>({assistantId,endpointId,isCurrent:()=>true,groundedTurn,conversation,runtimeSelfContext:{sourceRevision:'fixture',runtimeStatus:'ready',inputModalities:{text:'active',microphone:'activeForSession',visual:'inactive'},outputModalities:{text:'active',speechGeneration:'healthy',speechDelivery:'notObserved',presentation:'notConfigured'},endpointScope:'sessionEndpoint',audienceScope:'authenticatedSession',permissionState:'authenticatedSession',limitations:[]}})},sessionId);
 t.after(()=>session.close());
 await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId,audioInputId,format:frame(16000).format,continuationMode:'ordered-v1'}}));
 await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(16000)}));await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));
 const wire=events.filter(e=>e.event?.payload.type==='textDelta').map(e=>e.event.payload.text).join('');
 for(const text of contextualRenderings.slice(1)){assert.equal(wire.includes(text),mode==='valid',wire);assert.equal(JSON.stringify(history).includes(text),mode==='valid');}
 if(mode==='valid'){assert.ok(wire.includes(contextualRenderings[0]));assert.ok(batches.flatMap(b=>b.pairs).some(p=>p.antecedentStart===0&&p.start>0));}
 else if(mode!=='lateRevoked')assert.match(wire,/could not|do not|did not|lacked|unavailable/iu);
 if(mode==='ambiguous'||mode==='overlength')assert.ok(batches.flatMap(b=>b.pairs).some(p=>p.antecedentStart===0&&p.start>0));
 if(mode==='revoked')assert.ok(!wire.includes(contextualRenderings[0]));
 if(mode==='lateRevoked'){assert.ok(wire.includes(contextualRenderings[0]));assert.equal(staleTTS+staleHistory,0);assert.ok(events.findLast(e=>e.event?.payload.type==='terminal')?.event.payload.state!=='completed');assert.ok(spoken.every(text=>contextualRenderings[0].includes(text)));}else{assert.equal(spoken.join(' '),wire.replace(/\s+/gu,' ').trim());assert.equal(events.findLast(e=>e.event?.payload.type==='terminal')?.event.payload.state,'completed');}assert.ok(calls<=5&&checks<=4&&batches.length<=4);
});

test('frozen long fictional account preserves all planned facts through recognized voice', {timeout:10000},async t=>{
 const {longSource,longStatements,longProposal,longRender,longVerifier}=await import('./grounded-long-context-fixture.mjs');
 const sessionId=randomUUID(),assistantId=randomUUID(),endpointId=randomUUID(),audioInputId=randomUUID(),catalog={topicRef:'fixture-long',edition:'first',publicTerms:'Hill Workshop',aliases:[],fixedEdition:true};
 const source={...passage,title:'Hill Workshop',locator:'Story',edition:'first',text:longSource,digest:hash(longSource),rights:{policyRef:'fixture-derived',use:'passages',retain:'none'}};
 const events=[],history=[],spoken=[],batches=[];let calls=0,planned=0;
 const provider={async *generate(request){calls++;const task=request.sections.find(s=>s.kind==='policy').content,data=JSON.parse(request.sections.find(s=>s.kind==='userInput').content);let result;
 if(task.includes('Paraphrase the supplied ordered groups')){planned=data.groups.length;result=data.groups.flatMap(g=>{const text=longProposal(g,data.groups);return text?[{id:g.id,text}]:[];});}
 else if(task.includes('Independently assess entailment'))result={accepted:data.candidates.filter(c=>{const witness=c.antecedentStart===undefined?'':data.passages[c.index].text.slice(c.antecedentStart,c.start).trim();return longRender(c.quote,witness)===c.text;}).map(c=>c.id),complete:data.finalGroup};else assert.fail(task);
 yield {kind:'text',text:JSON.stringify(result)};yield {kind:'done'};}};
 const groundedTurn=createGroundedResearchPort({semanticVerifier:longVerifier(r=>batches.push(r)),topics:[catalog],provider,scope:{assistantId,sessionId},authority:()=>({scopeKey:'fixture',policyRevision:'r1',mode:'approvedTopics',approvedTopics:[catalog.topicRef],spoilerBoundary:'full',current:()=>true,admits:()=>true,sourceLineage:(_edition,q)=>({version:1,digests:[hash(q)]})}),lookup:async()=>[source]});
 const stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'Summarize the story of Hill Workshop.'}};yield {kind:'terminal',outcome:'succeeded'};}};
 const tts={async *synthesize(request){spoken.push(request.text);yield {kind:'data',segmentId:request.segmentId,frame:frame(48000)};yield {kind:'terminal',outcome:'succeeded'};}};
 const socket={readyState:1,send(raw){events.push(JSON.parse(raw));},close(){}};
 const conversation={read:()=>'[]',remember:value=>history.push(value),observe:()=>{}};
 const session=new AudioSession(socket,{stt,inference:provider,tts,outputLease:()=>({current:()=>true,release(){}}),prepare:({endpointId})=>({assistantId,endpointId,isCurrent:()=>true,groundedTurn,conversation,runtimeSelfContext:{sourceRevision:'fixture',runtimeStatus:'ready',inputModalities:{text:'active',microphone:'activeForSession',visual:'inactive'},outputModalities:{text:'active',speechGeneration:'healthy',speechDelivery:'notObserved',presentation:'notConfigured'},endpointScope:'sessionEndpoint',audienceScope:'authenticatedSession',permissionState:'authenticatedSession',limitations:[]}})},sessionId);
 t.after(()=>session.close());
 await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId,audioInputId,format:frame(16000).format,continuationMode:'ordered-v1'}}));await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(16000)}));await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));
 const wire=events.filter(e=>e.event?.payload.type==='textDelta').map(e=>e.event.payload.text).join('');const covered=longStatements.filter(s=>wire.includes(s));
 console.log(JSON.stringify({fixture:'frozen-long',sourceBytes:Buffer.byteLength(longSource),planned,calls,batches:batches.map(b=>b.pairs.length),covered:covered.length,expected:longStatements.length,witnesses:batches.flatMap(b=>b.pairs).filter(p=>p.antecedentStart!==undefined).length}));
 assert.equal(covered.length,longStatements.length);assert.ok(longStatements.every(s=>JSON.stringify(history).includes(s)));assert.equal(spoken.join(' '),wire.replace(/\s+/gu,' ').trim());assert.ok(planned<=12&&calls<=5&&batches.length<=4);assert.equal(events.findLast(e=>e.event?.payload.type==='terminal')?.event.payload.state,'completed');
});

test('embedded reference custody fences recognized voice TTS and history before semantic support', {timeout:10000},async t=>{
 const {witness,target,renderings,alternate,source,render,custodyVerifier}=await import('./grounded-custody-fixture.mjs');
 const {ResearchLibrary}=await import('@lifestream/storage-sqlite');
 const assistantId=randomUUID(),scope={assistantId,userId:randomUUID(),relationshipId:randomUUID(),deploymentId:randomUUID()},catalog={topicRef:'fixture-observatory',edition:'first',publicTerms:'Observatory Workshop',aliases:[],fixedEdition:true};
 const excluded=new Set();
 const run=async(regroup=false)=>{
 const sessionId=randomUUID(),endpointId=randomUUID(),audioInputId=randomUUID(),body=source(regroup),p={...passage,title:'Observatory Workshop',locator:'Story',edition:'first',sourceRevisionId:regroup?'r2':'r1',text:body,digest:hash(body),rights:{policyRef:'fixture-derived',use:'passages',retain:'passages'}};
 const events=[],history=[],spoken=[],offered=[],checked=[],batches=[],saved=[];
 const provider={async *generate(request){const policy=request.sections.find(s=>s.kind==='policy').content,data=JSON.parse(request.sections.find(s=>s.kind==='userInput').content);let result;
 if(policy.includes('Paraphrase the supplied ordered groups')){offered.push(...data.groups);result=data.groups.map(g=>({id:g.id,text:render(g.quote,regroup)}));}
 else if(policy.includes('Independently assess entailment')){checked.push(...data.candidates);result={accepted:data.candidates.filter(c=>[render(c.quote),render(c.quote,true)].includes(c.text)).map(c=>c.id),complete:data.finalGroup};}else assert.fail(policy);yield {kind:'text',text:JSON.stringify(result)};yield {kind:'done'};}};
 const groundedTurn=createGroundedResearchPort({semanticVerifier:custodyVerifier(r=>batches.push(r)),topics:[catalog],provider,scope:{assistantId,sessionId},authority:()=>({scopeKey:'fixture',policyRevision:'r1',mode:'approvedTopics',approvedTopics:[catalog.topicRef],spoilerBoundary:'full',current:()=>true,admits:()=>true,sourceLineage:(edition,quote)=>({version:1,digests:ResearchLibrary.statementIdentityDigests(scope,edition,quote)}),claimAdmits:c=>!c.sourceLineage?.digests.some(d=>excluded.has(d))}),lookup:async()=>[p],saveChecked:(_topic,_authority,_input,claims)=>{saved.push(...claims);}});
 const stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'Summarize the story of Observatory Workshop.'}};yield {kind:'terminal',outcome:'succeeded'};}};
 const tts={async *synthesize(request){spoken.push(request.text);yield {kind:'data',segmentId:request.segmentId,frame:frame(48000)};yield {kind:'terminal',outcome:'succeeded'};}};
 const socket={readyState:1,send(raw){events.push(JSON.parse(raw));},close(){}};
 const conversation={read:()=>'[]',remember:value=>history.push(value),observe:()=>{}};
 const session=new AudioSession(socket,{stt,inference:provider,tts,outputLease:()=>({current:()=>true,release(){}}),prepare:({endpointId})=>({assistantId,endpointId,isCurrent:()=>true,groundedTurn,conversation,runtimeSelfContext:{sourceRevision:'fixture',runtimeStatus:'ready',inputModalities:{text:'active',microphone:'activeForSession',visual:'inactive'},outputModalities:{text:'active',speechGeneration:'healthy',speechDelivery:'notObserved',presentation:'notConfigured'},endpointScope:'sessionEndpoint',audienceScope:'authenticatedSession',permissionState:'authenticatedSession',limitations:[]}})},sessionId);
 t.after(()=>session.close());
 await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId,audioInputId,format:frame(16000).format,continuationMode:'ordered-v1'}}));await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(16000)}));await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));
 const wire=events.filter(e=>e.event?.payload.type==='textDelta').map(e=>e.event.payload.text).join('');return {wire,spoken,history,offered,checked,batches,saved,events};
 };
 const cold=await run();assert.ok(renderings.every(v=>cold.wire.includes(v)),cold.wire);assert.ok(cold.batches.flatMap(b=>b.pairs).some(p=>p.quote.includes(target)&&p.antecedentStart===0));
 const opening=cold.saved.find(c=>c.clause.text===renderings[0]),dependent=cold.saved.find(c=>c.clause.text.includes(renderings[1]));assert.ok(opening&&dependent);for(const d of opening.clause.sourceLineage.digests){assert.ok(dependent.clause.sourceLineage.digests.includes(d));excluded.add(d);}
 for(const regroup of [false,true]){const fresh=await run(regroup);for(const content of [fresh.wire,fresh.spoken.join(' '),JSON.stringify(fresh.history),JSON.stringify(fresh.saved)]){assert.ok(!content.includes(renderings[1])&&!content.includes(alternate)&&!content.includes(renderings[0]),content);}assert.ok(fresh.wire.includes(renderings[3]));const citations=fresh.events.filter(e=>e.type==='groundedCitation');assert.ok(citations.length>0&&citations.every(c=>Number(/;span=(\d+)-/u.exec(c.locator)?.[1])>=source(regroup).indexOf(target)+target.length));assert.ok(fresh.offered.length&&fresh.offered.every(g=>!g.quote.includes(target)&&!g.quote.includes(witness)));assert.ok(fresh.checked.every(c=>!c.quote.includes(target)&&!c.quote.includes(witness)));assert.ok(fresh.batches.flatMap(b=>b.pairs).every(p=>!p.quote.includes(target)&&!p.quote.includes(witness)));assert.equal(fresh.spoken.join(' '),fresh.wire.replace(/\s+/gu,' ').trim());assert.equal(fresh.events.findLast(e=>e.event?.payload.type==='terminal')?.event.payload.state,'completed');}
});
