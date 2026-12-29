import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLifestreamServer} from '../src/index.ts';
import {loadProfile} from '../src/config/loader.ts';
import {groundedTopicIdentity,parseResearchHistoricalAt} from '../src/runtime/grounded-research.ts';
import {extensionSettings} from '../../../tests/fixtures/extension-settings.ts';

test('historical selection is explicit ISO, bounded and jurisdiction identities remain separate',()=>{
  const now=Date.parse('2026-12-02T00:00:00Z');
  assert.equal(parseResearchHistoricalAt('2020-02-29',now),Date.parse('2020-02-29T00:00:00Z'));
  assert.equal(parseResearchHistoricalAt('2020-02-29T01:30:00+01:00',now),Date.parse('2020-02-29T00:30:00Z'));
  for(const value of ['', '2020-02-30','2020-01-01T25:00:00Z','2020-01-01T00:00:00','2026-12-03','1900-01-01','yesterday'])assert.equal(parseResearchHistoricalAt(value,now),undefined,value);
  const base={topicRef:'public-civic',edition:'current',publicTerms:'Civic fixture',aliases:[]};
  assert.notEqual(groundedTopicIdentity({...base,jurisdiction:'North'},'full'),groundedTopicIdentity({...base,jurisdiction:'South'},'full'));
  assert.equal(groundedTopicIdentity(base,'full'),createHash('sha256').update(JSON.stringify(['public-civic','current','full'])).digest('hex'));
});

test('ordinary authenticated wiki reads current and explicit historical facts without egress or updated verification dates',{timeout:30000},async t=>{
  // Directory fsync is part of the real authentication safety owner. Run this
  // fixture on the supported POSIX host; Windows Node cannot fsync directories.
  if(process.platform==='win32')return t.skip('Run authenticated safety-directory fixture on the pinned POSIX host.');
  const root=await mkdtemp(join(tmpdir(),'grounded-wiki-http-'));
  const config=loadProfile('test');
  config.authority.authentication='local-password';
  config.storage={databasePath:':memory:',artifactDirectory:join(root,'artifacts')};
  const installerToken=randomBytes(32).toString('hex'),password='Synthetic-'+randomUUID();
  const catalog={topicRef:'fixture-civic',edition:'current',jurisdiction:'Synthetic Republic',publicTerms:'Synthetic Republic politics',pageTitle:'Synthetic Republic politics',aliases:['Synthetic Republic'],sections:[{heading:'Politics',spoilerClass:'premise'}],allowSaved:true,allowSave:true,freshnessMs:86400000,retentionMs:172800000};
  let reads=0;
  const app=createLifestreamServer({config,localAuth:{stateDirectory:join(root,'auth'),installerToken},groundedResearch:{library:true,topics:[catalog],allowedOrigins:['https://en.wikipedia.org'],rights:{policyRef:'fixture-policy',licenseUrl:'https://creativecommons.org/licenses/by-sa/4.0/',use:'passages',retain:'passages',render:'exactFixture'},read:async()=>{reads++;throw Error('Synthetic source offline');}}});
  await app.start();t.after(async()=>{await app.shutdown();await rm(root,{recursive:true,force:true});});
  const base='http://127.0.0.1:'+app.address().port,headers={origin:base,'content-type':'application/json'};
  const call=(path,body,override={})=>fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...headers,...override},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const setup=await call('/api/auth/v1/setup',{username:'synthetic-owner',password,installerToken});
  assert.equal(setup.status,201,await setup.clone().text());
  headers.cookie=setup.headers.get('set-cookie').split(';')[0];const session=(await setup.json()).session;headers['x-lifestream-csrf']=session.csrfToken;
  const userContext=await call('/api/auth/v1/user-context');
  assert.equal(userContext.status,200);headers['x-lifestream-user-context']=(await userContext.json()).contextRef;
  const context=await call('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession'});
  assert.ok(context.ok,await context.clone().text());
  const api=async(path,body)=>{const response=await call(path,body);assert.ok(response.ok,await response.clone().text());return response.json();};
  const assistant=await api('/api/admin/v1/assistants',{displayName:'Wiki fixture'});
  await api('/api/admin/v1/assistants/'+assistant.assistantId+'/activate',{profileId:assistant.profile.profileId,expectedActiveRevision:null});
  const relation=(await api('/api/admin/v1/assistants/'+assistant.assistantId+'/relationships',{userId:session.principalId})).relationship;
  const route='/api/admin/v1/assistants/'+assistant.assistantId+'/relationships/'+relation.relationshipId+'/understanding/v1';
  const settings={...extensionSettings.understanding,enabled:true,researchMode:'approvedTopics',approvedTopicRefs:[catalog.topicRef],policyRefs:['fixture-policy'],spoilerPolicy:'allow'};
  const draft=await api(route,{schemaVersion:'1.0.0',operation:'draft',idempotencyKey:randomUUID(),expectedActiveConfigurationId:null,settings});
  const active=draft.records[0];await api(route,{schemaVersion:'1.0.0',operation:'activate',idempotencyKey:randomUUID(),configurationId:active.configurationId,expectedRevision:active.revision,confirmed:true});
  const binding={assistantId:assistant.assistantId,relationshipId:relation.relationshipId,principalId:session.principalId,sessionId:session.sessionId};
  const authority=app.admin.researchAuthority(binding,catalog,app.groundedResearchConfig);assert.ok(authority?.libraryContext?.allowSave);
  assert.notEqual(authority.policyRevision,authority.libraryContext.policyRevision,'v3 acquisition identity must not invalidate safe v2 retained policy');
  const library=app.admin.discovery.repository.research,c=authority.libraryContext,id=groundedTopicIdentity(catalog,'full'),token=library.snapshot(c,id),now=Date.now()-1000;
  const source={sourceId:'b'.repeat(64),revisionId:'c'.repeat(64),family:'fixture',publisher:'fixture',title:'Synthetic source',url:'https://en.wikipedia.org/wiki/Special:PermanentLink/7',canonicalUrl:'https://en.wikipedia.org/wiki/Synthetic_Republic_politics',locator:'fixture:politics',edition:catalog.edition,language:'en',sourceType:'publicReference',publishedAt:null,updatedAt:null,retrievedAt:now,checkedAt:now,digest:'a'.repeat(64),extractor:'mediawiki-section-v2',rightsPolicy:'fixture-policy',rightsUntil:null,rights:'derived'};
  const historicalFrom=Date.parse('2020-01-01T00:00:00Z'),historicalUntil=Date.parse('2021-01-01T00:00:00Z');
  const claim={claimId:'fixture-claim',revisionId:'fixture-claim-revision',statement:'The synthetic council adopted the fixture charter.',subject:'synthetic council',predicate:'adopted',value:'fixture charter',edition:catalog.edition,effectiveFrom:historicalFrom,effectiveUntil:historicalUntil,asOf:now,checkedAt:now,uncertainty:'Attributed fixture.',spoilerClass:'premise',epistemicClass:'attributed',verificationMode:'time_bounded',nextCheckAt:now+86400000,usableUntil:now+86400000,purgeAfter:now+172800000};
  library.commit(c,token,{topic:{topicId:id,title:catalog.publicTerms,aliases:[...catalog.aliases],edition:catalog.edition,language:'en',purpose:'answer',boundary:'full'},sources:[source],claims:[claim],evidence:[{claimRevision:claim.revisionId,sourceRevision:source.revisionId,locator:source.locator,stance:'support',disposition:'paraphrased',entailment:'Synthetic bounded fact.'}],check:{checkId:'fixture-check',from:historicalFrom,through:historicalUntil,checkedThrough:historicalUntil,attempted:[source.revisionId],completeSources:[source.revisionId],status:'complete',completedAt:now,reason:'Complete fixture interval only.'}});
  const path='/api/runtime/v1/assistants/'+assistant.assistantId+'/research/'+id,params='relationshipId='+relation.relationshipId;
  const current=await api(path+'?'+params);
  assert.equal(current.selection.status,'current');assert.equal(current.selection.historicalAt,null);
  assert.equal(current.topics[0].topic.jurisdiction,catalog.jurisdiction);assert.deepEqual(current.topics[0].claims,[]);
  const historical=await api(path+'?'+params+'&historicalAt=2020-06-01');
  assert.equal(historical.selection.status,'historical');assert.equal(historical.selection.historicalAt,Date.parse('2020-06-01'));
  assert.equal(historical.topics[0].status,'historical');assert.equal(historical.topics[0].claims[0].statement,claim.statement);
  assert.equal(historical.topics[0].claims[0].checkedAt,now);assert.equal(historical.topics[0].claims[0].status,'historical');
  assert.equal(historical.topics[0].coverage.checkedThrough,historicalUntil);assert.equal(historical.topics[0].coverage.reason,'Complete fixture interval only.');
  let coverageCalls=0;
  app.providers.inference.generate=async function*(request){
    const policy=request.sections.find(s=>s.kind==='policy').content;
    assert.ok(policy.includes('Assess whether the saved checked clauses'),'history must use retained evidence coverage, not unrestricted inference');
    const data=JSON.parse(request.sections.find(s=>s.kind==='userInput').content);
    assert.equal(data.historicalAt,Date.parse('2020-06-01'));assert.equal(data.clauses.length,1);
    assert.equal(data.clauses[0].fact.effectiveFrom,historicalFrom);coverageCalls++;
    yield {kind:'text',text:JSON.stringify({complete:true,ids:[data.clauses[0].id]})};yield {kind:'done'};
  };
  const talk=async userInput=>{const response=await call('/api/runtime/v1/messages',{assistantId:assistant.assistantId,relationshipId:relation.relationshipId,userInput,requestId:randomUUID()});assert.equal(response.status,200,await response.clone().text());return response.text();};
  const offline=await talk('As of 2020-06-01, what did the Synthetic Republic council adopt?');
  assert.match(offline,/historical selection 2020-06-01/);assert.ok(offline.includes(claim.statement));assert.equal(coverageCalls,1);assert.equal(reads,0,'historical covered question must be cache-only even with a live lookup grant');
  for(const date of ['2020-02-30','2999-10-22','2020-13-01','2020-01-01T28:00:00Z']) {
    const denied=await talk('As of '+date+', what did the Synthetic Republic council adopt?');
    assert.match(denied,/valid historical date/i);
    assert.ok(!denied.includes(claim.statement));
    assert.equal(coverageCalls,1);
    assert.equal(reads,0,'an unresolved historical question cannot fall through to current acquisition');
  }
  const currentTalk=await talk('What did the Synthetic Republic council adopt?');
  assert.ok(!currentTalk.includes(claim.statement));assert.equal(coverageCalls,1);assert.equal(reads,1,'current question may attempt its own approved source but not reuse expired historical fact');
  const unchanged=await api(path+'?'+params+'&historicalAt=2020-06-01');
  assert.equal(unchanged.topics[0].claims[0].checkedAt,now);

  assert.deepEqual((await api(path+'?'+params+'&historicalAt=2020-06-01&q=fixture%20charter')).topics[0].claims.map(c=>c.statement),[claim.statement]);
  assert.deepEqual((await api(path+'?'+params+'&q=fixture%20charter')).topics,[],'expired claim is not a current FTS result');
  assert.equal((await api(path+'?'+params+'&q=Synthetic%20Republic')).topics[0].topic.topicId,id,'current scoped FTS title hit');
  for(const query of ['historicalAt=2020-02-30','historicalAt=2999-01-01','historicalAt=2020-01-01&historicalAt=2020-01-02'])assert.equal((await call(path+'?'+params+'&'+query)).status,422);
  assert.equal((await call(path+'?'+params+'&historicalAt=2020-06-01',undefined,{cookie:''})).status,401);
  assert.equal((await call(path+'?'+params+'&historicalAt=2020-06-01',{})).status,422);
  const exclusion=await call('/api/runtime/v1/assistants/'+assistant.assistantId+'/research/exclusions?'+params,{kind:'source',id:source.sourceId,idempotencyKey:randomUUID()});
  assert.equal(exclusion.status,200,await exclusion.clone().text());
  const excluded=await api(path+'?'+params+'&historicalAt=2020-06-01');
  assert.ok(!JSON.stringify(excluded).includes(claim.statement));
});

// Real local-password HTTP routes, fixture source and deterministic independent provider.
test('derived multi-paragraph SSE and tagged claim/revision POST erasure survive restart and older backup',{timeout:60000},async t=>{
 if(process.platform==='win32')return t.skip('POSIX safety-directory fixture');
 const {pairs,paragraphSource,faithful,mistakes,mistakenRendering,semanticFixture}=await import('./grounded-derived-typed-fixture.mjs');
 const former=await import('./grounded-derived-paragraph-fixture.mjs');
 const root=await mkdtemp(join(tmpdir(),'derived-paragraph-http-'));
 const config=loadProfile('test');config.authority.authentication='local-password';config.storage={databasePath:join(root,'state.sqlite'),artifactDirectory:join(root,'artifacts')};
 const installerToken=randomBytes(32).toString('hex'),password='Synthetic-'+randomUUID(),backup=join(root,'older.sqlite');
 const topic={topicRef:'fixture-theater',edition:'first',fixedEdition:true,publicTerms:'Copper Theater',pageTitle:'Copper Theater',aliases:[],sections:[{heading:'Story',spoilerClass:'full'}],allowSaved:true,allowSave:true};
 let reads=0,checks=0,proposals=0,mode='copy',multi=0,multiChecks=0,badOffered=0,profileRevision='d';
 const verifier=()=>{const fixture=semanticFixture(pair=>faithful(pair.quote)===pair.statement),profile={...fixture.profile,profileSha256:profileRevision.repeat(64)};return {...fixture,profile,async verify(request,signal){return {...await fixture.verify(request,signal),profile};}};};
 const make=()=>createLifestreamServer({config,localAuth:{stateDirectory:join(root,'auth'),installerToken},groundedResearch:{semanticVerifier:verifier(),library:true,topics:[topic],allowedOrigins:['https://en.wikipedia.org'],rights:{policyRef:'fixture-derived',licenseUrl:'https://creativecommons.org/licenses/by-sa/4.0/',use:'passages',retain:'passages'},read:async()=>{reads++;return new Response(JSON.stringify({query:{pages:[{pageid:881,title:topic.pageTitle,revisions:[{revid:12,timestamp:'2026-01-01T00:00:00Z',slots:{main:{content:'== Story ==\n'+(mode==='unsupported'?former.paragraphSource:paragraphSource)}}}]}]}}),{headers:{'content-type':'application/json'}});}}});
 let app=make();await app.start();t.after(async()=>{await app.shutdown();await rm(root,{recursive:true,force:true});});
 let base='http://127.0.0.1:'+app.address().port;const headers={origin:base,'content-type':'application/json'};
 const call=(path,body,override={})=>fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...headers,...override},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const api=async(path,body)=>{const response=await call(path,body);assert.ok(response.ok,await response.clone().text());return response.json();};
 const setup=await call('/api/auth/v1/setup',{username:'synthetic-owner',password,installerToken});assert.equal(setup.status,201,await setup.clone().text());headers.cookie=setup.headers.get('set-cookie').split(';')[0];const session=(await setup.json()).session;headers['x-lifestream-csrf']=session.csrfToken;
 headers['x-lifestream-user-context']=(await api('/api/auth/v1/user-context')).contextRef;await api('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession'});
 const assistant=await api('/api/admin/v1/assistants',{displayName:'Theater fixture'});await api('/api/admin/v1/assistants/'+assistant.assistantId+'/activate',{profileId:assistant.profile.profileId,expectedActiveRevision:null});
 const relation=(await api('/api/admin/v1/assistants/'+assistant.assistantId+'/relationships',{userId:session.principalId})).relationship;
 const route='/api/admin/v1/assistants/'+assistant.assistantId+'/relationships/'+relation.relationshipId+'/understanding/v1';
 const settings={...extensionSettings.understanding,enabled:true,researchMode:'approvedTopics',approvedTopicRefs:[topic.topicRef],policyRefs:['fixture-derived'],spoilerPolicy:'allow'};
 const draft=await api(route,{schemaVersion:'1.0.0',operation:'draft',idempotencyKey:randomUUID(),expectedActiveConfigurationId:null,settings});const active=draft.records[0];await api(route,{schemaVersion:'1.0.0',operation:'activate',idempotencyKey:randomUUID(),configurationId:active.configurationId,expectedRevision:active.revision,confirmed:true});
 const generate=async function*(request){
  const policy=request.sections.find(s=>s.kind==='policy').content,data=JSON.parse(request.sections.find(s=>s.kind==='userInput').content);assert.ok(!JSON.stringify(data).includes('sourceLineage'));let result;
  if((policy.includes('Paraphrase the supplied ordered groups')||policy.includes('Select relevant supplied ordered groups'))){proposals++;multi+=data.groups.filter(g=>g.quote.includes('\n\n')).length;result=mode==='empty'?[]:mode==='valid'&&policy.includes('Select relevant supplied ordered groups')?data.groups.filter(g=>g.renderable).map(g=>({id:g.id})):data.groups.map(g=>({id:g.id,text:mode==='unsupported'?former.faithful(g.quote):mode==='copy'?g.quote.replace(/\s+/gu,' '):mistakenRendering(mode,g.quote)+(mode==='incorrect'?' Ada purchased a bicycle.':'')}));}
  else if(policy.includes('Independently assess entailment')){checks++;if(mistakes[mode])badOffered+=data.candidates.filter(c=>c.text.toLowerCase().includes(mistakes[mode][1].toLowerCase())).length;multiChecks+=data.candidates.filter(c=>c.quote.includes('\n\n')&&c.text===faithful(c.quote)+(mode==='incorrect'?' Ada purchased a bicycle.':'')).length;result={accepted:data.candidates.filter(c=>mistakes[mode]?mistakenRendering(mode,c.quote)===c.text:faithful(c.quote)===c.text).map(c=>c.id),complete:data.finalGroup};}
  else if(policy.includes('Assess whether the saved checked clauses'))result=(mode==='fresh'||mistakes[mode])?{complete:false,ids:[]}:{complete:true,ids:data.clauses.map(c=>c.id)};
  else assert.fail('Unexpected inference');yield {kind:'text',text:JSON.stringify(result)};yield {kind:'done'};
 };
 app.providers.inference.generate=generate;
 const talk=async()=>{const res=await call('/api/runtime/v1/messages',{assistantId:assistant.assistantId,relationshipId:relation.relationshipId,userInput:'Summarize the story of Copper Theater.',requestId:randomUUID()});assert.equal(res.status,200,await res.clone().text());return res.text();};
 const rootPath='/api/runtime/v1/assistants/'+assistant.assistantId+'/research',params='?relationshipId='+relation.relationshipId,query=rootPath+'/'+groundedTopicIdentity(topic,'full')+params,exclusions=rootPath+'/exclusions'+params;
 const readback=async()=>{const view=await api(query);assert.ok(!JSON.stringify(view).includes('sourceLineage'));return view.topics.flatMap(t=>t.claims);};
 mode='unsupported';const unproved=await talk();assert.match(unproved,/lacked permitted rendered wording|did not pass independent verification/);assert.ok(checks<=4);assert.ok(former.pairs.every(pair=>!unproved.includes(pair[0])&&!unproved.includes(pair[1])));assert.equal((await readback()).length,0);
 for(const bad of ['copy','empty','incorrect']){mode=bad;const before=checks,beforeMulti=multiChecks,wire=await talk();assert.ok(!wire.includes('purchased a bicycle'));for(const pair of pairs)assert.ok(!wire.includes(pair[0])&&!wire.includes(pair[1]));if(bad==='incorrect'){assert.ok(checks-before<=4,'bounded checks may see unsupported draft but may not release it');assert.ok(multiChecks>=beforeMulti);}else{assert.equal(checks,before);assert.match(wire,/lacked permitted rendered wording/);}assert.equal((await readback()).length,0);}
 assert.ok(multi>0,'source must exercise multi-paragraph groups');mode='valid';let before=checks,beforeMulti=multiChecks;const cold=await talk();for(const pair of pairs)assert.ok(cold.includes(pair[1]),cold);assert.ok(checks>before&&multiChecks>beforeMulti);assert.ok(checks-before<=4);assert.match(cold,/interaction.completed/);
 const saved=await readback();assert.ok(saved.length>=3);assert.ok(saved.every(c=>/^derived-v1-[a-f0-9]{64}$/.test(c.claimId)&&/^derived-v1-[a-f0-9]{64}$/.test(c.revisionId)));const readCount=reads;assert.ok((await talk()).includes(pairs.at(-1)[1]));assert.equal(reads,readCount);
 for(const [bad,[_,incorrect]] of Object.entries(mistakes)){mode=bad;const before=checks,wire=await talk();assert.ok(checks>before,'faithful sibling must reach inaccurate checker');assert.ok(badOffered>0,'independent verifier must reject the inaccurate value despite generator acceptance');assert.ok(!wire.toLowerCase().includes(incorrect.toLowerCase()));assert.ok(pairs.some(pair=>wire.includes(pair[1])));const current=await readback();assert.ok(!JSON.stringify(current).toLowerCase().includes(incorrect.toLowerCase()));const retained=app.database.connection.prepare('SELECT payload FROM research_claims').all(),projection=app.database.connection.prepare('SELECT content FROM research_projection').all();assert.ok(!JSON.stringify({retained,projection}).toLowerCase().includes(incorrect.toLowerCase()));}
 mode='valid';
 await app.database.backup(backup);
 const a=saved[0],b=saved[1];
 for(const kind of ['topic','source'])assert.equal((await call(exclusions,{kind,id:a.claimId,idempotencyKey:randomUUID()})).status,422);
 for(const id of [a.claimId+'x',a.claimId+'\n'])assert.equal((await call(exclusions,{kind:'claim',id,idempotencyKey:randomUUID()})).status,422);
 assert.equal((await call(exclusions,{kind:'claim',id:'derived-v2-'+a.claimId.slice(-64),idempotencyKey:randomUUID()})).status,422);
 assert.equal((await call(exclusions,{kind:'claim',id:'derived-v1-'+'f'.repeat(64),idempotencyKey:randomUUID()})).status,409);
 assert.equal((await call(exclusions,{kind:'claim',id:a.claimId,idempotencyKey:randomUUID()},{'x-lifestream-csrf':''})).status,403);
 for(const id of [a.claimId,b.revisionId]){const body={kind:'claim',id,idempotencyKey:randomUUID()};assert.equal((await call(exclusions,body)).status,200);assert.equal((await call(exclusions,body)).status,200);}
 const kept=await readback();assert.ok(kept.length>0);assert.ok(kept.every(c=>c.claimId!==a.claimId&&c.revisionId!==b.revisionId));
 const removedPairs=pairs.filter(pair=>a.statement.includes(pair[1])||b.statement.includes(pair[1]));assert.ok(removedPairs.length>0);
 const absent=wire=>{for(const pair of removedPairs)assert.ok(!wire.includes(pair[0])&&!wire.includes(pair[1]),wire);};
 const checkKept=async()=>{const view=await readback();assert.ok(view.every(c=>c.claimId!==a.claimId&&c.revisionId!==b.revisionId));for(const claim of kept)assert.ok(view.some(c=>c.claimId===claim.claimId));};
 mode='valid';absent(await talk());mode='fresh';absent(await talk());
 const signIn=async()=>{delete headers.cookie;delete headers['x-lifestream-csrf'];delete headers['x-lifestream-user-context'];const login=await call('/api/auth/v1/sign-in',{username:'synthetic-owner',password});assert.equal(login.status,200,await login.clone().text());headers.cookie=login.headers.get('set-cookie').split(';')[0];headers['x-lifestream-csrf']=(await login.json()).session.csrfToken;headers['x-lifestream-user-context']=(await api('/api/auth/v1/user-context')).contextRef;await api('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession'});};
 const restart=async()=>{await app.shutdown();app=make();await app.start();app.providers.inference.generate=generate;base='http://127.0.0.1:'+app.address().port;headers.origin=base;await signIn();};
 await restart();mode='valid';absent(await talk());await checkKept();
 await app.shutdown();config.storage.databasePath=backup;app=make();await app.start();app.providers.inference.generate=generate;base='http://127.0.0.1:'+app.address().port;headers.origin=base;await signIn();
 mode='valid';absent(await talk());await checkKept();mode='fresh';absent(await talk());
 // The same retained facts cannot silently inherit a different selected profile.
 profileRevision='e';await restart();assert.equal((await readback()).length,0);
 const readsBeforeProfileChange=reads;mode='valid';absent(await talk());assert.equal(reads,readsBeforeProfileChange+1);
 assert.equal((await readback()).length,0);
});

test('contextual source through authenticated ordinary text, retention and profile restart',{timeout:60000},async t=>{
 if(process.platform==='win32')return t.skip('POSIX safety-directory fixture');
 const {contextualSource,contextualOpening,contextualReference,contextualEnding,contextualAmbiguous,contextualRenderings,contextualRendering,contextualProposal,contextualVerifier}=await import('./grounded-contextual-fixture.mjs');
 const {semanticFixture}=await import('./grounded-derived-typed-fixture.mjs');
 const root=await mkdtemp(join(tmpdir(),'contextual-roof-http-'));
 const config=loadProfile('test');config.authority.authentication='local-password';config.storage={databasePath:join(root,'state.sqlite'),artifactDirectory:join(root,'artifacts')};
 const installerToken=randomBytes(32).toString('hex'),password='Synthetic-'+randomUUID();
 const topic={topicRef:'fixture-roof',edition:'first',fixedEdition:true,publicTerms:'Roof Workshop',pageTitle:'Roof Workshop',aliases:[],sections:[{heading:'Story',spoilerClass:'full'}],allowSaved:true,allowSave:true};
 let reads=0,mode='revoked',profileRevision='d',checks=0,proposals=0,available=true;
 const verifier=()=>{available=true;const profile={...semanticFixture(()=>false).profile,profileSha256:profileRevision.repeat(64)};return {profile,current:()=>available,async verify(request){const v=contextualVerifier(mode);const result=await v.verify(request);if(mode==='revoked')available=false;return {...result,profile};}};};
 const make=()=>createLifestreamServer({config,localAuth:{stateDirectory:join(root,'auth'),installerToken},groundedResearch:{semanticVerifier:verifier(),library:true,topics:[topic],allowedOrigins:['https://en.wikipedia.org'],rights:{policyRef:'fixture-derived',licenseUrl:'https://creativecommons.org/licenses/by-sa/4.0/',use:'passages',retain:'passages'},read:async()=>{reads++;const body=mode==='ambiguous'?contextualSource.replace(contextualOpening,contextualAmbiguous):mode==='missing'?[contextualReference,contextualEnding].join(' '):contextualSource;return new Response(JSON.stringify({query:{pages:[{pageid:882,title:topic.pageTitle,revisions:[{revid:12,timestamp:'2026-01-01T00:00:00Z',slots:{main:{content:'== Story ==\n'+body}}}]}]}}),{headers:{'content-type':'application/json'}});}}});
 let app=make();await app.start();t.after(async()=>{await app.shutdown();await rm(root,{recursive:true,force:true});});
 let base='http://127.0.0.1:'+app.address().port;const headers={origin:base,'content-type':'application/json'};
 const call=(path,body)=>fetch(base+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
 const api=async(path,body)=>{const response=await call(path,body);assert.ok(response.ok,await response.clone().text());return response.json();};
 const bind=async response=>{headers.cookie=response.headers.get('set-cookie').split(';')[0];const session=(await response.json()).session;headers['x-lifestream-csrf']=session.csrfToken;headers['x-lifestream-user-context']=(await api('/api/auth/v1/user-context')).contextRef;await api('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession'});return session;};
 const setup=await call('/api/auth/v1/setup',{username:'synthetic-owner',password,installerToken});assert.equal(setup.status,201);const session=await bind(setup);
 const assistant=await api('/api/admin/v1/assistants',{displayName:'Roof fixture'});await api('/api/admin/v1/assistants/'+assistant.assistantId+'/activate',{profileId:assistant.profile.profileId,expectedActiveRevision:null});
 const relation=(await api('/api/admin/v1/assistants/'+assistant.assistantId+'/relationships',{userId:session.principalId})).relationship;
 const route='/api/admin/v1/assistants/'+assistant.assistantId+'/relationships/'+relation.relationshipId+'/understanding/v1';
 const settings={...extensionSettings.understanding,enabled:true,researchMode:'approvedTopics',approvedTopicRefs:[topic.topicRef],policyRefs:['fixture-derived'],spoilerPolicy:'allow'};
 const draft=await api(route,{schemaVersion:'1.0.0',operation:'draft',idempotencyKey:randomUUID(),expectedActiveConfigurationId:null,settings});const active=draft.records[0];await api(route,{schemaVersion:'1.0.0',operation:'activate',idempotencyKey:randomUUID(),configurationId:active.configurationId,expectedRevision:active.revision,confirmed:true});
 const generate=async function*(request){const policy=request.sections.find(s=>s.kind==='policy').content,data=JSON.parse(request.sections.find(s=>s.kind==='userInput').content);let result;
 if(policy.includes('Paraphrase the supplied ordered groups')){proposals++;result=data.groups.flatMap(g=>{const text=contextualProposal(g);return text?[{id:g.id,text}]:[];});}
 else if(policy.includes('Independently assess entailment')){checks++;result={accepted:data.candidates.filter(c=>contextualRendering(c.quote)===c.text).map(c=>c.id),complete:data.finalGroup};}
 else if(policy.includes('Assess whether the saved checked clauses'))result=mode==='warm'?{complete:true,ids:data.clauses.map(c=>c.id)}:{complete:false,ids:[]};
 else assert.fail(policy);yield {kind:'text',text:JSON.stringify(result)};yield {kind:'done'};};
 app.providers.inference.generate=generate;
 const talk=async()=>{const res=await call('/api/runtime/v1/messages',{assistantId:assistant.assistantId,relationshipId:relation.relationshipId,userInput:'Summarize the story of Roof Workshop.',requestId:randomUUID()});assert.equal(res.status,200,await res.clone().text());return res.text();};
 const query='/api/runtime/v1/assistants/'+assistant.assistantId+'/research/'+groundedTopicIdentity(topic,'full')+'?relationshipId='+relation.relationshipId;
 const readback=async()=>(await api(query)).topics.flatMap(t=>t.claims);
 const restart=async()=>{await app.shutdown();app=make();await app.start();app.providers.inference.generate=generate;base='http://127.0.0.1:'+app.address().port;headers.origin=base;delete headers.cookie;delete headers['x-lifestream-csrf'];delete headers['x-lifestream-user-context'];const login=await call('/api/auth/v1/sign-in',{username:'synthetic-owner',password});assert.equal(login.status,200);await bind(login);};
 const revoked=await talk();assert.match(revoked,/Independent verification became unavailable/);assert.match(revoked,/interaction.completed/);assert.ok(contextualRenderings.every(s=>!revoked.includes(s)));assert.equal(app.database.connection.prepare('SELECT count(*) n FROM research_claims').get().n,0);
 await restart();
 for(const variant of ['ambiguous','overlength','missing']){mode=variant;const before=checks,wire=await talk();assert.match(wire,/interaction.completed/);assert.ok(contextualRenderings.slice(1).every(s=>!wire.includes(s)));assert.match(wire,/could not|did not|lacked/iu);assert.ok(checks-before<=4);}
 mode='valid';const before=checks,cold=await talk();assert.ok(contextualRenderings.every(s=>cold.includes(s)),cold);assert.ok(checks-before<=4);assert.match(cold,/interaction.completed/);
 const saved=await readback();assert.ok(saved.some(c=>c.statement.includes(contextualRenderings[1])));const rows=app.database.connection.prepare('SELECT payload FROM research_claims').all().map(r=>JSON.parse(r.payload));const contextual=rows.find(r=>r.statement.includes(contextualRenderings[1]));const opening=rows.find(r=>r.statement===contextualRenderings[0]);assert.ok(contextual&&opening);assert.ok(opening.sourceLineage.digests.every(d=>contextual.sourceLineage.digests.includes(d)));assert.ok(!JSON.stringify(rows).includes(contextualReference));
 mode='warm';const count=reads;await restart();const warm=await talk();assert.ok(contextualRenderings.every(s=>warm.includes(s)));assert.equal(reads,count);
 // Erasing the supporting opening removes its dependent rendering as well.
 const exclusions='/api/runtime/v1/assistants/'+assistant.assistantId+'/research/exclusions?relationshipId='+relation.relationshipId;
 assert.equal((await call(exclusions,{kind:'claim',id:opening.claimId,idempotencyKey:randomUUID()})).status,200);
 assert.ok((await readback()).every(c=>!c.statement.includes(contextualRenderings[1])));
 profileRevision='e';await restart();assert.equal((await readback()).length,0);mode='valid';const changed=await talk();assert.ok(contextualRenderings.every(s=>!changed.includes(s)));assert.equal(reads,count+1);assert.equal((await readback()).length,0);
 assert.ok(proposals>0);
});

test('frozen long fictional account through authenticated SSE and retained restart',{timeout:60000},async t=>{
 if(process.platform==='win32')return t.skip('POSIX safety-directory fixture');
 const {longSource,longStatements,longProposal,longRender,longVerifier}=await import('./grounded-long-context-fixture.mjs');
 const root=await mkdtemp(join(tmpdir(),'long-workshop-http-'));
 const config=loadProfile('test');config.authority.authentication='local-password';config.storage={databasePath:join(root,'state.sqlite'),artifactDirectory:join(root,'artifacts')};
 const installerToken=randomBytes(32).toString('hex'),password='Synthetic-'+randomUUID();
 const topic={topicRef:'fixture-long',edition:'first',fixedEdition:true,publicTerms:'Hill Workshop',pageTitle:'Hill Workshop',aliases:[],sections:[{heading:'Story',spoilerClass:'full'}],allowSaved:true,allowSave:true};
 let reads=0,checks=0,proposals=0,warm=false;const batches=[];
 const make=()=>createLifestreamServer({config,localAuth:{stateDirectory:join(root,'auth'),installerToken},groundedResearch:{semanticVerifier:longVerifier(r=>batches.push(r)),library:true,topics:[topic],allowedOrigins:['https://en.wikipedia.org'],rights:{policyRef:'fixture-derived',licenseUrl:'https://creativecommons.org/licenses/by-sa/4.0/',use:'passages',retain:'passages'},read:async()=>{reads++;return new Response(JSON.stringify({query:{pages:[{pageid:883,title:topic.pageTitle,revisions:[{revid:13,timestamp:'2026-01-01T00:00:00Z',slots:{main:{content:'== Story ==\n'+longSource}}}]}]}}),{headers:{'content-type':'application/json'}});}}});
 let app=make();await app.start();t.after(async()=>{await app.shutdown();await rm(root,{recursive:true,force:true});});
 let base='http://127.0.0.1:'+app.address().port;const headers={origin:base,'content-type':'application/json'};
 const call=(path,body)=>fetch(base+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
 const api=async(path,body)=>{const response=await call(path,body);assert.ok(response.ok,await response.clone().text());return response.json();};
 const bind=async response=>{headers.cookie=response.headers.get('set-cookie').split(';')[0];const session=(await response.json()).session;headers['x-lifestream-csrf']=session.csrfToken;headers['x-lifestream-user-context']=(await api('/api/auth/v1/user-context')).contextRef;await api('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession'});return session;};
 const setup=await call('/api/auth/v1/setup',{username:'synthetic-owner',password,installerToken});assert.equal(setup.status,201);const session=await bind(setup);
 const assistant=await api('/api/admin/v1/assistants',{displayName:'Hill fixture'});await api('/api/admin/v1/assistants/'+assistant.assistantId+'/activate',{profileId:assistant.profile.profileId,expectedActiveRevision:null});
 const relation=(await api('/api/admin/v1/assistants/'+assistant.assistantId+'/relationships',{userId:session.principalId})).relationship;
 const route='/api/admin/v1/assistants/'+assistant.assistantId+'/relationships/'+relation.relationshipId+'/understanding/v1';
 const settings={...extensionSettings.understanding,enabled:true,researchMode:'approvedTopics',approvedTopicRefs:[topic.topicRef],policyRefs:['fixture-derived'],spoilerPolicy:'allow'};
 const draft=await api(route,{schemaVersion:'1.0.0',operation:'draft',idempotencyKey:randomUUID(),expectedActiveConfigurationId:null,settings});const active=draft.records[0];await api(route,{schemaVersion:'1.0.0',operation:'activate',idempotencyKey:randomUUID(),configurationId:active.configurationId,expectedRevision:active.revision,confirmed:true});
 const generate=async function*(request){const policy=request.sections.find(s=>s.kind==='policy').content,data=JSON.parse(request.sections.find(s=>s.kind==='userInput').content);let result;
 if(policy.includes('Paraphrase the supplied ordered groups')){proposals++;result=data.groups.flatMap(g=>{const text=longProposal(g,data.groups);return text?[{id:g.id,text}]:[];});}
 else if(policy.includes('Independently assess entailment')){checks++;result={accepted:data.candidates.filter(c=>{const witness=c.antecedentStart===undefined?'':data.passages[c.index].text.slice(c.antecedentStart,c.start).trim();return longRender(c.quote,witness)===c.text;}).map(c=>c.id),complete:data.finalGroup};}
 else if(policy.includes('Assess whether the saved checked clauses'))result=warm?{complete:true,ids:data.clauses.map(c=>c.id)}:{complete:false,ids:[]};
 else assert.fail(policy);yield {kind:'text',text:JSON.stringify(result)};yield {kind:'done'};};
 app.providers.inference.generate=generate;
 const talk=async()=>{const res=await call('/api/runtime/v1/messages',{assistantId:assistant.assistantId,relationshipId:relation.relationshipId,userInput:'Summarize the story of Hill Workshop.',requestId:randomUUID()});assert.equal(res.status,200,await res.clone().text());return res.text();};
 const query='/api/runtime/v1/assistants/'+assistant.assistantId+'/research/'+groundedTopicIdentity(topic,'full')+'?relationshipId='+relation.relationshipId;
 const readback=async()=>(await api(query)).topics.flatMap(t=>t.claims);
 const restart=async()=>{await app.shutdown();app=make();await app.start();app.providers.inference.generate=generate;base='http://127.0.0.1:'+app.address().port;headers.origin=base;delete headers.cookie;delete headers['x-lifestream-csrf'];delete headers['x-lifestream-user-context'];const login=await call('/api/auth/v1/sign-in',{username:'synthetic-owner',password});assert.equal(login.status,200);await bind(login);};
 const cold=await talk();const covered=longStatements.filter(v=>cold.includes(v)).length;console.log(JSON.stringify({fixture:'frozen-long-authenticated',covered,expected:longStatements.length,proposals,checks,batches:batches.map(b=>b.pairs.length)}));assert.equal(covered,longStatements.length,cold);assert.match(cold,/interaction.completed/);assert.ok(proposals===1&&checks<=4&&batches.length<=4);
 const saved=await readback();assert.ok(longStatements.every(v=>saved.some(c=>c.statement.includes(v))));assert.ok(!JSON.stringify(app.database.connection.prepare('SELECT payload FROM research_claims').all()).includes(longSource));
 warm=true;const count=reads;await restart();const reused=await talk();assert.ok(longStatements.every(v=>reused.includes(v)));assert.equal(reads,count);
});

for(const exclusionKind of ['claimId','revisionId'])test('embedded reference custody after owner '+exclusionKind+' exclusion through authenticated SSE',{timeout:60000},async t=>{
 if(process.platform==='win32')return t.skip('POSIX safety-directory fixture');
 const {witness,target,adjacent,unrelated,renderings,alternate,source,render,custodyVerifier}=await import('./grounded-custody-fixture.mjs');
 const root=await mkdtemp(join(tmpdir(),'embedded-custody-http-'));
 const config=loadProfile('test');config.authority.authentication='local-password';config.storage={databasePath:join(root,'state.sqlite'),artifactDirectory:join(root,'artifacts')};
 const installerToken=randomBytes(32).toString('hex'),password='Synthetic-'+randomUUID(),backup=join(root,'older.sqlite');
 const topic={topicRef:'fixture-observatory',edition:'first',fixedEdition:true,publicTerms:'Observatory Workshop',pageTitle:'Observatory Workshop',aliases:[],sections:[{heading:'Story',spoilerClass:'full'}],allowSaved:true,allowSave:true};
 let reads=0,mode='valid',profileRevision='d';const offered=[],checked=[],batches=[];
 const verifier=()=>{const fixture=custodyVerifier(r=>batches.push(r)),profile={...fixture.profile,profileSha256:profileRevision.repeat(64)};return {...fixture,profile,async verify(request){return {...await fixture.verify(request),profile};}};};
 const make=()=>createLifestreamServer({config,localAuth:{stateDirectory:join(root,'auth'),installerToken},groundedResearch:{semanticVerifier:verifier(),library:true,topics:[topic],allowedOrigins:['https://en.wikipedia.org'],rights:{policyRef:'fixture-derived',licenseUrl:'https://creativecommons.org/licenses/by-sa/4.0/',use:'passages',retain:'passages'},read:async()=>{reads++;return new Response(JSON.stringify({query:{pages:[{pageid:884,title:topic.pageTitle,revisions:[{revid:mode==='regroup'?15:14,timestamp:'2026-01-01T00:00:00Z',slots:{main:{content:'== Story ==\n'+source(mode==='regroup')}}}]}]}}),{headers:{'content-type':'application/json'}});}}});
 let app=make();await app.start();t.after(async()=>{await app.shutdown();await rm(root,{recursive:true,force:true});});
 let base='http://127.0.0.1:'+app.address().port;const headers={origin:base,'content-type':'application/json'};
 const call=(path,body)=>fetch(base+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
 const api=async(path,body)=>{const response=await call(path,body);assert.ok(response.ok,await response.clone().text());return response.json();};
 const bind=async response=>{headers.cookie=response.headers.get('set-cookie').split(';')[0];const session=(await response.json()).session;headers['x-lifestream-csrf']=session.csrfToken;headers['x-lifestream-user-context']=(await api('/api/auth/v1/user-context')).contextRef;await api('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession'});return session;};
 const setup=await call('/api/auth/v1/setup',{username:'synthetic-owner',password,installerToken});assert.equal(setup.status,201);const session=await bind(setup);
 const assistant=await api('/api/admin/v1/assistants',{displayName:'Observatory fixture'});await api('/api/admin/v1/assistants/'+assistant.assistantId+'/activate',{profileId:assistant.profile.profileId,expectedActiveRevision:null});
 const relation=(await api('/api/admin/v1/assistants/'+assistant.assistantId+'/relationships',{userId:session.principalId})).relationship;
 const route='/api/admin/v1/assistants/'+assistant.assistantId+'/relationships/'+relation.relationshipId+'/understanding/v1';
 const settings={...extensionSettings.understanding,enabled:true,researchMode:'approvedTopics',approvedTopicRefs:[topic.topicRef],policyRefs:['fixture-derived'],spoilerPolicy:'allow'};
 const draft=await api(route,{schemaVersion:'1.0.0',operation:'draft',idempotencyKey:randomUUID(),expectedActiveConfigurationId:null,settings});const active=draft.records[0];await api(route,{schemaVersion:'1.0.0',operation:'activate',idempotencyKey:randomUUID(),configurationId:active.configurationId,expectedRevision:active.revision,confirmed:true});
 const generate=async function*(request){const policy=request.sections.find(s=>s.kind==='policy').content,data=JSON.parse(request.sections.find(s=>s.kind==='userInput').content);let result;
 if(policy.includes('Paraphrase the supplied ordered groups')){offered.push(...data.groups);result=data.groups.map(g=>({id:g.id,text:render(g.quote,mode==='regroup')}));}
 else if(policy.includes('Independently assess entailment')){checked.push(...data.candidates);result={accepted:data.candidates.filter(c=>[render(c.quote),render(c.quote,true)].includes(c.text)).map(c=>c.id),complete:data.finalGroup};}
 else if(policy.includes('Assess whether the saved checked clauses'))result=mode==='warm'?{complete:true,ids:data.clauses.map(c=>c.id)}:{complete:false,ids:[]};
 else assert.fail(policy);yield {kind:'text',text:JSON.stringify(result)};yield {kind:'done'};};
 app.providers.inference.generate=generate;
 const talk=async()=>{const res=await call('/api/runtime/v1/messages',{assistantId:assistant.assistantId,relationshipId:relation.relationshipId,userInput:'Summarize the story of Observatory Workshop.',requestId:randomUUID()});assert.equal(res.status,200,await res.clone().text());return res.text();};
 const query='/api/runtime/v1/assistants/'+assistant.assistantId+'/research/'+groundedTopicIdentity(topic,'full')+'?relationshipId='+relation.relationshipId;
 const readback=async()=>(await api(query)).topics.flatMap(t=>t.claims);
 const restart=async()=>{await app.shutdown();app=make();await app.start();app.providers.inference.generate=generate;base='http://127.0.0.1:'+app.address().port;headers.origin=base;delete headers.cookie;delete headers['x-lifestream-csrf'];delete headers['x-lifestream-user-context'];const login=await call('/api/auth/v1/sign-in',{username:'synthetic-owner',password});assert.equal(login.status,200);await bind(login);};
 const cold=await talk();assert.ok(renderings.every(t=>cold.includes(t)),cold);assert.match(cold,/interaction.completed/);
 assert.ok(offered.some(g=>g.quote.includes(target)&&g.antecedentQuote===witness));assert.ok(batches.flatMap(b=>b.pairs).some(p=>p.quote.includes(target)&&p.antecedentStart===0));
 const rows=()=>app.database.connection.prepare('SELECT payload FROM research_claims').all().map(r=>JSON.parse(r.payload));
 const initialRows=rows(),opening=initialRows.find(r=>r.statement===renderings[0]),dependent=initialRows.find(r=>r.statement.includes(renderings[1])),disjoint=initialRows.find(r=>r.statement===renderings[3]);assert.ok(opening&&dependent&&disjoint);assert.ok(opening.sourceLineage.digests.every(d=>dependent.sourceLineage.digests.includes(d)));assert.ok(!JSON.stringify(initialRows).includes(target));
 await app.database.backup(backup);
 const exclusions='/api/runtime/v1/assistants/'+assistant.assistantId+'/research/exclusions?relationshipId='+relation.relationshipId;
 assert.equal((await call(exclusions,{kind:'claim',id:opening[exclusionKind],idempotencyKey:randomUUID()})).status,200);
 const absent=wire=>{for(const forbidden of [renderings[0],renderings[1],alternate,witness,target])assert.ok(!wire.includes(forbidden),wire);assert.ok(wire.includes(renderings[3]),wire);};
 const allowed=async()=>{const saved=await readback();assert.ok(saved.every(c=>!c.statement.includes(renderings[0])&&!c.statement.includes(renderings[1])&&!c.statement.includes(alternate)));assert.ok(saved.some(c=>c.claimId===disjoint.claimId));};
 await allowed();assert.deepEqual(rows().find(r=>r.claimId===disjoint.claimId),disjoint);mode='warm';const count=reads;absent(await talk());assert.equal(reads,count);
 const fresh=async variant=>{mode=variant;offered.length=checked.length=batches.length=0;const before=reads,wire=await talk();assert.equal(reads,before+1);absent(wire);const citations=[...wire.matchAll(/event: message\.citation\r?\ndata: ([^\r\n]+)/gu)].map(m=>JSON.parse(m[1]));assert.ok(citations.length>0&&citations.every(c=>Number(/;span=(\d+)-/u.exec(c.locator)?.[1])>=source(variant==='regroup').indexOf(target)+target.length));assert.ok(offered.length>0);assert.ok(offered.every(g=>!g.quote.includes(target)&&!g.quote.includes(witness)&&!(g.antecedentQuote??'').includes(witness)));assert.ok(checked.every(c=>!c.quote.includes(target)&&!c.quote.includes(witness)));assert.ok(batches.flatMap(b=>b.pairs).every(p=>!p.quote.includes(target)&&!p.quote.includes(witness)));assert.ok(rows().every(r=>!r.statement.includes(renderings[0])&&!r.statement.includes(renderings[1])&&!r.statement.includes(alternate)));};
 await fresh('fresh');await fresh('regroup');await allowed();
 await restart();mode='warm';absent(await talk());await allowed();await fresh('fresh');
 await app.shutdown();config.storage.databasePath=backup;app=make();await app.start();app.providers.inference.generate=generate;base='http://127.0.0.1:'+app.address().port;headers.origin=base;delete headers.cookie;delete headers['x-lifestream-csrf'];delete headers['x-lifestream-user-context'];const login=await call('/api/auth/v1/sign-in',{username:'synthetic-owner',password});assert.equal(login.status,200);await bind(login);
 mode='warm';absent(await talk());await allowed();await fresh('regroup');
 profileRevision='e';await restart();assert.equal((await readback()).length,0);await fresh('fresh');assert.equal((await readback()).length,0);
});

test('interleaved library lookups retain their own expiry, rights and snapshot through completion',async()=>{
 const {groundedLibraryPorts}=await import('../src/runtime/grounded-library.ts');
 const topics=['North','South'].map(name=>({topicRef:name,publicTerms:name,aliases:[],edition:'edition',fixedEdition:true}));
 const tokenFor=topicId=>({topicId,revision:0,scopeKey:topicId});
 const retired=new Set();
 let allowed=true;
 const db={
  snapshot:(_scope,id)=>tokenFor(id),isCurrent:(scope,token)=>scope.current()&&!retired.has(token.topicId),
  read:(_scope,id)=>({token:tokenFor(id),checks:[{from:10,through:30,checkedThrough:30,status:'complete',completeSources:[]}],
    claims:[{revisionId:'claim',statement:'The vessel arrived.',status:'current',edition:'edition',spoilerClass:'full',
    effectiveFrom:null,effectiveUntil:null,evidence:[{sourceRevision:'rev',locator:'chapter',stance:'support'}],
    sources:[{revisionId:'rev',sourceId:'fixture',title:'Vessel',url:'https://example.invalid/article'}],
    subject:'vessel',predicate:'arrived',value:'yes'}]})
 };
 const authority={spoilerBoundary:'full',current:()=>true,savedAdmits:()=>allowed,
   libraryContext:{allowRead:true,allowSave:true,fixedEdition:true}};
 const port=groundedLibraryPorts(db);
 const make=()=>({userText:'The vessel?',interactionId:randomUUID(),signal:new AbortController().signal,current:()=>true});
 const a=make(),b=make();
 const one=port.readSaved(topics[0],authority,a);
 const two=port.readSaved(topics[1],authority,b);
 assert.equal(one.clauses.length,1);assert.equal(two.clauses.length,1);
 const {groundedTopicIdentity}=await import('../src/runtime/grounded-research.ts');
 retired.add(groundedTopicIdentity(topics[0],'full'));
 assert.equal(port.freshCurrent(a),false);
 assert.equal(port.freshCurrent(b),true);
 assert.equal(port.saveChecked(topics[0],authority,a,[])?.(),false);
 assert.equal(port.freshCurrent(b),true);
 assert.equal(two.checkedIntervals.length,0);
 allowed=false;
 assert.equal(two.admits(two.clauses[0]),false);
 assert.equal(port.saveChecked(topics[1],authority,b,[])?.(),true);
});
