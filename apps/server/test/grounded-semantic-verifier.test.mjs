import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {createGroundedResearchPort} from '../src/runtime/grounded-research.ts';
import {bindSemanticVerifier,verifySemanticBatch} from '../src/runtime/grounded-semantic-verifier.ts';
import {semanticFixture} from './grounded-derived-typed-fixture.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const quote='During the storm, Elin sheltered two visitors in the station; when the rain stopped, Elin led both guests to safety.';
const statement='Elin gave two travelers refuge at the station during the storm; after the rainfall ended, Elin guided both travelers to safety.';
const topic={topicRef:'generic-narrative',edition:'first',publicTerms:'Harbor Station',aliases:[],fixedEdition:true};
const passage={sourceId:'fixture-public-source',sourceRevisionId:'fixture-public-revision',sourceFamily:'fixture',title:'Harbor Station',canonicalUrl:'https://example.invalid/station',locator:'Story',edition:'first',text:quote,digest:hash(quote),spoilerClass:'full',rights:{policyRef:'fixture-policy',use:'passages',retain:'passages'}};
for(const mode of ['supported','wrongActor','wrongCount','missing','negated','mixed','wrongCause','uncertain','missingVerifier','wrongProfile','wrongRequest','malformed','partial','overlength','late','revoked','cancelled','direct'])test('independent semantic host gate: '+mode,{timeout:5000},async()=>{
 let current=true,checks=0,calls=0,reads=0,saves=0;
 const proposed={wrongActor:statement.replaceAll('Elin','Nora'),wrongCount:statement.replace('two','three'),missing:statement.split('; ')[0]+'.',negated:statement.replace('guided','did not guide'),mixed:statement+' Elin later bought a bicycle.',wrongCause:statement.replace('after the rainfall ended','because the guests complained')}[mode]??statement;
 const fixture=semanticFixture(pair=>pair.statement===statement&&pair.quote===quote);
 const verifier={...fixture,async verify(request,signal){
  checks++;assert.equal(request.maxSequenceTokens,512);assert.equal(request.context[0].text,quote);assert.equal(request.pairs[0].quote,quote);assert.equal(request.pairs[0].statement,proposed);assert.ok(!JSON.stringify(request).includes('PRIVATE USER CONVERSATION'));
  if(mode==='late'){await new Promise(resolve=>setTimeout(resolve,1200));assert.equal(signal.aborted,true);}
  if(mode==='revoked')current=false;
  if(mode==='cancelled')controller.abort();
  const result=await fixture.verify(request);
  if(mode==='wrongProfile')return {...result,profile:{...result.profile,profileSha256:'f'.repeat(64)}};
  if(mode==='partial')return {...result,decisions:[]};
  if(mode==='wrongRequest')return {...result,requestDigest:'e'.repeat(64)};
  if(mode==='malformed')return {...result,decisions:['yes']};
  if(mode==='overlength')return {...result,decisions:['overlength']};
  if(mode==='uncertain')return {...result,decisions:['uncertain']};
  return result;
 }};
 const provider={async *generate(request){calls++;const task=request.sections.find(s=>s.kind==='policy').content,data=JSON.parse(request.sections.find(s=>s.kind==='userInput').content);let result;if(task.includes('Paraphrase the supplied ordered groups'))result=data.groups.map(g=>({id:g.id,text:proposed}));else if(task.includes('Independently assess entailment'))result={accepted:data.candidates.filter(c=>c.text===proposed).map(c=>c.id),complete:data.finalGroup};else assert.fail(task);yield {kind:'text',text:JSON.stringify(result)};yield {kind:'done'};}};
 const port=createGroundedResearchPort({topics:[topic],provider,scope:{assistantId:randomUUID(),sessionId:randomUUID()},semanticVerifier:mode==='missingVerifier'?undefined:verifier,authority:()=>({scopeKey:'fixture',policyRevision:'fixture',mode:'approvedTopics',approvedTopics:[topic.topicRef],spoilerBoundary:'full',current:()=>current,admits:()=>current,sourceLineage:()=>({version:1,digests:[hash(quote)]})}),lookup:async()=>{reads++;return [passage];},saveChecked:(_topic,_authority,_input,claims)=>{saves+=claims.length;}});
 const controller=new AbortController(),input={userText:mode==='direct'?'Hello.':'Summarize the story of Harbor Station.',conversation:'PRIVATE USER CONVERSATION',interactionId:randomUUID(),deadlineAt:new Date(Date.now()+4000).toISOString(),signal:controller.signal,current:()=>current};
 const turn=await port.start(input);
 if(mode==='direct'){assert.equal(turn,null);assert.equal(reads+calls+checks,0);return;}
 assert.ok(turn);const chunks=[];for await(const chunk of turn.generate(provider,{}, {signal:controller.signal}))chunks.push(chunk);
 const text=chunks.filter(c=>c.kind==='text').map(c=>c.text).join('');
 if(mode==='supported'){assert.ok(text.includes(statement),text);assert.equal(saves,1);assert.ok(turn.citationFor(statement));}
 else {assert.ok(!text.includes(proposed),text);assert.equal(saves,0);assert.equal(turn.citationFor(proposed),undefined);if(mode==='revoked'||mode==='cancelled')assert.equal(chunks.length,0);}
 assert.ok(calls<=5&&checks<=4);
 if(mode==='missingVerifier')assert.equal(calls+checks,0);else assert.equal(checks,1);
});
test('bound profile drift and nonmatching exact evidence cannot authorize a batch',async()=>{
 const fixture=semanticFixture(()=>true);let calls=0;const mutable={...fixture,profile:{...fixture.profile},verify:async request=>{calls++;return fixture.verify(request);}};
 const adapter=bindSemanticVerifier(mutable),controller=new AbortController();
 const pair={statement,quote,sourceRevision:passage.sourceRevisionId,locator:passage.locator,sourceLocator:passage.locator,start:0,end:quote.length,sourceDigest:passage.digest};
 const context=[{title:passage.title,edition:passage.edition,locator:passage.locator,sourceRevision:passage.sourceRevisionId,digest:passage.digest,text:quote}];
 assert.deepEqual(await verifySemanticBatch(adapter,[pair],[{...context[0],text:quote.slice(1)}],controller.signal,Date.now()+1000,()=>true),undefined);assert.equal(calls,0);
 const oversized='A'.repeat(41000),extra={...context[0],text:oversized,digest:hash(oversized),sourceRevision:'other'};
 assert.equal(await verifySemanticBatch(adapter,[pair],[...context,extra],controller.signal,Date.now()+1000,()=>true),undefined);assert.equal(calls,0);
 mutable.profile.profileSha256='e'.repeat(64);assert.equal(adapter.current(),false);assert.deepEqual(await verifySemanticBatch(adapter,[pair],context,controller.signal,Date.now()+1000,()=>true),undefined);assert.equal(calls,0);
});

test('twelve narrow planned groups respect four semantic batches and one-second calls',{timeout:12000},async()=>{
 const names=['Aster','Beryl','Cato','Dara','Eris','Fenn','Galen','Hana','Iris','Juno','Kato','Lina'];
 const pairs=names.map(name=>[name+' supervised repairs to a glass furnace.', 'Repairs to a glass furnace were overseen by '+name+'.']);
 const text=pairs.map(p=>p[0]).join('\n\n'),source={...passage,text,digest:hash(text),title:'Glass Foundry'};
 const catalog={...topic,publicTerms:'Glass Foundry'};let planned=0,calls=0,checks=0;const size=[],times=[];
 const fixture=semanticFixture(pair=>pairs.some(([q,s])=>pair.quote===q&&pair.statement===s));
 const verifier={...fixture,async verify(request){size.push(request.pairs.length);const started=Date.now();await new Promise(r=>setTimeout(r,850));times.push(Date.now()-started);return fixture.verify(request);}};
 const provider={async *generate(request){calls++;const task=request.sections.find(s=>s.kind==='policy').content,data=JSON.parse(request.sections.find(s=>s.kind==='userInput').content);let result;if(task.includes('Paraphrase the supplied ordered groups')){planned=data.groups.length;result=data.groups.map(g=>({id:g.id,text:pairs.find(p=>p[0]===g.quote)[1]}));}else if(task.includes('Independently assess entailment')){checks++;result={accepted:data.candidates.filter(c=>pairs.some(p=>p[0]===c.quote&&p[1]===c.text)).map(c=>c.id),complete:data.finalGroup};}else assert.fail(task);yield {kind:'text',text:JSON.stringify(result)};yield {kind:'done'};}};
 const port=createGroundedResearchPort({topics:[catalog],provider,semanticVerifier:verifier,scope:{assistantId:randomUUID(),sessionId:randomUUID()},authority:()=>({scopeKey:'fixture',policyRevision:'fixture',mode:'approvedTopics',approvedTopics:[catalog.topicRef],spoilerBoundary:'full',current:()=>true,admits:()=>true,sourceLineage:(_e,quote)=>({version:1,digests:[hash(quote)]})}),lookup:async()=>[source]});
 const controller=new AbortController(),turn=await port.start({userText:'Who supervised repairs at Glass Foundry?',interactionId:randomUUID(),deadlineAt:new Date(Date.now()+10000).toISOString(),signal:controller.signal,current:()=>true});assert.ok(turn);
 const chunks=[];for await(const c of turn.generate(provider,{}, {signal:controller.signal}))chunks.push(c);
 const wire=chunks.filter(c=>c.kind==='text').map(c=>c.text).join('');assert.equal(planned,12);assert.equal(calls,5);assert.equal(checks,4);assert.deepEqual(size,[1,3,3,3]);assert.ok(times.every(t=>t<1000)&&times.reduce((a,b)=>a+b,0)<4000);assert.equal(pairs.filter(p=>wire.includes(p[1])).length,10);assert.match(wire,/could not verify all/iu);assert.equal(chunks.at(-1).kind,'done');
});

test('self-contained midparagraph fact needs no irrelevant unselected prelude',async()=>{
 const {midPrelude,midTarget,midStatement}=await import('./grounded-long-context-fixture.mjs');const text=midPrelude+' '+midTarget,source={...passage,text,digest:hash(text)};let checks=0;
 const verifier=semanticFixture(pair=>pair.quote===midTarget&&pair.statement===midStatement&&pair.antecedentStart===undefined);
 const provider={async *generate(request){const task=request.sections.find(s=>s.kind==='policy').content,data=JSON.parse(request.sections.find(s=>s.kind==='userInput').content);let result;if(task.includes('Paraphrase the supplied ordered groups'))result=data.groups.filter(g=>g.quote===midTarget).map(g=>({id:g.id,text:midStatement}));else if(task.includes('Independently assess entailment')){checks++;result={accepted:data.candidates.filter(c=>c.quote===midTarget&&c.text===midStatement).map(c=>c.id),complete:data.finalGroup};}else assert.fail(task);yield {kind:'text',text:JSON.stringify(result)};yield {kind:'done'};}};
 const port=createGroundedResearchPort({topics:[topic],provider,semanticVerifier:verifier,scope:{assistantId:randomUUID(),sessionId:randomUUID()},authority:()=>({scopeKey:'fixture',policyRevision:'fixture',mode:'approvedTopics',approvedTopics:[topic.topicRef],spoilerBoundary:'full',current:()=>true,admits:()=>true,sourceLineage:(_e,q)=>({version:1,digests:[hash(q)]})}),lookup:async()=>[source]});
 const controller=new AbortController(),turn=await port.start({userText:'Who supervised repairs at Harbor Station?',interactionId:randomUUID(),deadlineAt:new Date(Date.now()+5000).toISOString(),signal:controller.signal,current:()=>true});const chunks=[];for await(const c of turn.generate(provider,{}, {signal:controller.signal}))chunks.push(c);const wire=chunks.filter(c=>c.kind==='text').map(c=>c.text).join('');assert.ok(wire.includes(midStatement),wire);assert.ok(!wire.includes(midPrelude));assert.equal(checks,1);assert.equal(chunks.at(-1).kind,'done');
});

test('self-contained selected broad midparagraph target retains honest planned gap',async()=>{
 const {midPrelude,midTarget,midStatement}=await import('./grounded-long-context-fixture.mjs');const prelude=midPrelude.split('. ')[0]+'.',text=prelude+' '+midTarget,source={...passage,text,digest:hash(text)};let checked=0;
 const verifier=semanticFixture(pair=>pair.quote===midTarget&&pair.statement===midStatement&&pair.antecedentStart===undefined);
 const provider={async *generate(request){const task=request.sections.find(s=>s.kind==='policy').content,data=JSON.parse(request.sections.find(s=>s.kind==='userInput').content);let result;if(task.includes('Paraphrase the supplied ordered groups'))result=data.groups.filter(g=>g.quote===midTarget).map(g=>({id:g.id,text:midStatement}));else if(task.includes('Independently assess entailment')){checked++;result={accepted:data.candidates.filter(c=>c.quote===midTarget&&c.text===midStatement).map(c=>c.id),complete:data.finalGroup};}else assert.fail(task);yield {kind:'text',text:JSON.stringify(result)};yield {kind:'done'};}};
 const port=createGroundedResearchPort({topics:[topic],provider,semanticVerifier:verifier,scope:{assistantId:randomUUID(),sessionId:randomUUID()},authority:()=>({scopeKey:'fixture',policyRevision:'fixture',mode:'approvedTopics',approvedTopics:[topic.topicRef],spoilerBoundary:'full',current:()=>true,admits:()=>true,sourceLineage:(_e,q)=>({version:1,digests:[hash(q)]})}),lookup:async()=>[source]});
 const controller=new AbortController(),turn=await port.start({userText:'Summarize the story of Harbor Station.',interactionId:randomUUID(),deadlineAt:new Date(Date.now()+5000).toISOString(),signal:controller.signal,current:()=>true});const chunks=[];for await(const c of turn.generate(provider,{}, {signal:controller.signal}))chunks.push(c);const wire=chunks.filter(c=>c.kind==='text').map(c=>c.text).join('');assert.ok(wire.includes(midStatement),wire);assert.ok(!wire.includes(prelude));assert.match(wire,/could not|cannot/iu);assert.equal(checked,1);assert.equal(chunks.at(-1).kind,'done');
});

for(const mode of ['valid','ambiguous','erased','extraFact','overlength','missing'])test('independently checked unrendered witness: '+mode,async()=>{
 const {contextualSource,contextualOpening,contextualReference,contextualEnding,contextualAmbiguous,contextualRenderings,contextualRendering,contextualVerifier}=await import('./grounded-contextual-fixture.mjs');
 const text=mode==='ambiguous'?contextualSource.replace(contextualOpening,contextualAmbiguous):mode==='missing'?[contextualReference,contextualEnding].join(' '):contextualSource,source={...passage,text,digest:hash(text)};let checked=0,saved=[];
 const verifier=contextualVerifier(mode,()=>checked++);
 const provider={async *generate(request){const task=request.sections.find(s=>s.kind==='policy').content,data=JSON.parse(request.sections.find(s=>s.kind==='userInput').content);let result;if(task.includes('Paraphrase the supplied ordered groups'))result=data.groups.filter(g=>g.quote.startsWith(contextualReference)&&g.antecedentQuote).map(g=>({id:g.id,text:contextualRendering(g.quote)+(mode==='extraFact'?' '+contextualRenderings[0]:'')}));else if(task.includes('Independently assess entailment'))result={accepted:data.candidates.filter(c=>!c.text.includes('marker-')).map(c=>c.id),complete:data.finalGroup};else assert.fail(task);yield {kind:'text',text:JSON.stringify(result)};yield {kind:'done'};}};
 const port=createGroundedResearchPort({topics:[topic],provider,semanticVerifier:verifier,scope:{assistantId:randomUUID(),sessionId:randomUUID()},authority:()=>({scopeKey:'fixture',policyRevision:'fixture',mode:'approvedTopics',approvedTopics:[topic.topicRef],spoilerBoundary:'full',current:()=>true,admits:()=>true,sourceLineage:(_e,q)=>({version:1,digests:[hash(q)]}),claimAdmits:c=>mode!=='erased'||!c.sourceLineage?.digests.includes(hash(contextualOpening))}),lookup:async()=>[source],saveChecked:(_t,_a,_i,claims)=>{saved=claims;}});
 const controller=new AbortController(),turn=await port.start({userText:'Summarize the story of Harbor Station.',interactionId:randomUUID(),deadlineAt:new Date(Date.now()+5000).toISOString(),signal:controller.signal,current:()=>true});const chunks=[];for await(const c of turn.generate(provider,{}, {signal:controller.signal}))chunks.push(c);const wire=chunks.filter(c=>c.kind==='text').map(c=>c.text).join('');assert.equal(wire.includes(contextualRenderings[1]),mode==='valid',wire);assert.ok(!wire.includes(contextualRenderings[0]));assert.match(wire,/could not|cannot|did not|lacked/iu);assert.equal(saved.length,mode==='valid'?1:0);if(mode==='valid')assert.ok(saved[0].clause.sourceLineage.digests.includes(hash(contextualOpening)));if(['valid','ambiguous','extraFact','overlength'].includes(mode))assert.equal(checked,1);else assert.equal(checked,0);
});

test('two different source bodies for one revision and locator cannot authorize a paraphrase',async()=>{
 const fixture=semanticFixture(()=>true);let calls=0;
 const adapter=bindSemanticVerifier({...fixture,verify:async request=>{calls++;return fixture.verify(request);}});
 const pair={statement,quote,sourceRevision:passage.sourceRevisionId,locator:passage.locator,sourceLocator:passage.locator,start:0,end:quote.length,sourceDigest:passage.digest};
 const first={title:passage.title,edition:passage.edition,locator:passage.locator,sourceRevision:passage.sourceRevisionId,digest:passage.digest,text:quote};
 const conflicting=quote.replace('two','three');
 for(const conflict of [{...first,text:conflicting,digest:hash(conflicting)},{...first,edition:'another edition'}]){
  const result=await verifySemanticBatch(adapter,[pair],[first,conflict],new AbortController().signal,Date.now()+1000,()=>true);
  assert.equal(result,undefined);
 }
 assert.equal(calls,0);
});
