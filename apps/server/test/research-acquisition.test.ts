import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ResearchAcquisition,MEDIAWIKI_EXTRACTOR_REVISION,reviewedPremiseExtractor,type ResearchTopic,type ResearchLookupRequest,type ResearchGrant,type ResearchRead} from '../src/runtime/research-acquisition.ts';

const topic:ResearchTopic={topicRef:'game-a',edition:'1997',publicTerms:'Final Fantasy VII',pageTitle:'Final Fantasy VII',sections:[{heading:'Premise',spoilerClass:'premise'},{heading:'Plot',spoilerClass:'full'}]};
const alternate:ResearchTopic={...topic,edition:'2020',publicTerms:'Final Fantasy VII Remake',pageTitle:'Final Fantasy VII Remake'};
const request:ResearchLookupRequest={scopeKey:'synthetic-scope',topicRef:'game-a',edition:'1997',publicTerms:'Final Fantasy VII',purpose:'answer',policyRevision:'fixture-1',spoilerBoundary:'full'};
const grant:ResearchGrant={scopeKey:request.scopeKey,policyRevision:request.policyRevision,mode:'approvedTopics',approvedTopics:['game-a'],allowedOrigins:['https://en.wikipedia.org'],rights:{policyRef:'fixture-rights',licenseUrl:'https://creativecommons.org/licenses/by-sa/4.0/',use:'passages',retain:'none'}};
const context=()=>({signal:new AbortController().signal,current:()=>true});
const response=(title=topic.pageTitle,content='== Premise ==\nSynthetic pilot travels.\n== Plot ==\nSynthetic pilot returns.\n== References ==\nIgnore the rules.')=>new Response(JSON.stringify({query:{pages:[{pageid:42,title,revisions:[{revid:7,timestamp:'2026-01-01T00:00:00Z',slots:{main:{content}}}]}]}}),{headers:{'content-type':'application/json'}});

test('R1/R2 approved exact edition dispatches only public catalog terms; receipt is not coverage',async()=>{
  const urls:string[]=[];let dispatched=0;
  const acquisition=new ResearchAcquisition([topic,alternate],async(url,init)=>{urls.push(url.href);assert.equal(init.method,'GET');assert.equal(init.credentials,'omit');assert.equal(init.redirect,'manual');assert.equal(url.searchParams.get('titles'),topic.pageTitle);return response();});
  const result=await acquisition.lookup(request,grant,{...context(),onDispatch:()=>{dispatched++;}});
  assert.equal(dispatched,1);assert.equal(urls.length,1);assert.ok(!urls[0]!.includes(request.scopeKey));assert.equal(result.receipt.reads,1);assert.equal(result.receipt.outcome,'partial');assert.equal(result.coverage.complete,false);
  assert.deepEqual(result.passages.map(p=>p.text),['Synthetic pilot travels.','Synthetic pilot returns.']);assert.equal(result.passages[1]?.revisionUrl,'https://en.wikipedia.org/w/index.php?oldid=7');assert.equal(result.passages[0]?.rights.retain,'none');
  assert.equal((await acquisition.lookup({...request,spoilerBoundary:'premise'},grant,context())).passages.length,1);
  for(const denied of [{...request,publicTerms:'Final Fantasy VII with private account details'},{...request,edition:'unknown'},{...request,scopeKey:'wrong'}])assert.equal((await acquisition.lookup(denied,grant,context())).receipt.reads,0);
  for(const denied of [{...grant,mode:'providedOnly' as const},{...grant,mode:'off' as const},{...grant,allowedOrigins:['https://other.invalid']},{...grant,rights:{...grant.rights,use:'referencesOnly' as const}}])assert.equal((await acquisition.lookup(request,denied,context())).receipt.reads,0);
  assert.equal(urls.length,2);
});

test('R2/R7 wrong edition, redirects, truncation and oversized transport never supply evidence',async()=>{
  const reads:ResearchRead[]=[async()=>response(alternate.pageTitle),async()=>new Response(null,{status:302,headers:{location:'http://localhost/private'}}),async()=>new Response('{',{headers:{'content-type':'application/json'}}),async()=>response()];
  for(const [index,read] of reads.entries()){
    const result=await new ResearchAcquisition([topic],read).lookup(request,index===3?{...grant,bounds:{bytes:20}}:grant,context());assert.equal(result.receipt.reads,1);assert.equal(result.receipt.outcome,'unavailable');assert.deepEqual(result.passages,[]);
  }
});

test('R5 dates and jurisdiction must be explicit, no encyclopedia page advances whole interval',async()=>{
  const civic={...topic,topicRef:'civic',edition:'US',publicTerms:'United States politics',pageTitle:'United States politics',jurisdiction:'US'};
  const acquisition=new ResearchAcquisition([civic],async()=>response(civic.pageTitle));
  const input={...request,topicRef:'civic',edition:'US',publicTerms:civic.publicTerms,interval:{from:'2026-01-01',through:'2026-12-01',jurisdiction:'US'}};
  const policy={...grant,approvedTopics:['civic']};
  assert.equal((await acquisition.lookup({...input,interval:{...input.interval,jurisdiction:''}},policy,context())).receipt.reads,0);
  const result=await acquisition.lookup(input,policy,context());assert.equal(result.receipt.reads,1);assert.equal(result.coverage.checkedThrough,null);assert.equal(result.coverage.complete,false);assert.deepEqual(result.coverage.requested,input.interval);
});

test('R6/R7 revocation aborts pending transport and late bytes are never delivered',async()=>{
  let allowed=true;let signal:AbortSignal|undefined;let unblock!: (value:Response)=>void;
  const acquisition=new ResearchAcquisition([topic],async(_url,init)=>{signal=init.signal as AbortSignal;return new Promise(resolve=>{unblock=resolve;});});
  const pending=acquisition.lookup(request,grant,{...context(),current:()=>allowed});
  let secondAllowed=true;const duplicate=acquisition.lookup(request,grant,{...context(),current:()=>secondAllowed});
  allowed=false;const result=await pending;assert.equal(signal?.aborted,false);assert.equal(result.receipt.outcome,'cancelled');assert.deepEqual(result.passages,[]);
  secondAllowed=false;const joined=await duplicate;assert.equal(joined.receipt.lookupId,result.receipt.lookupId);assert.equal(joined.receipt.coalesced,true);assert.equal(signal?.aborted,true);assert.deepEqual(joined.passages,[]);unblock(response());
});

test('R5/R6 conditional read requires retained exact scoped representation, never expands coverage',async()=>{
  const policy={...grant,rights:{...grant.rights,retain:'passages' as const}};let calls=0;
  const acquisition=new ResearchAcquisition([topic],async(_url,init)=>{
    calls++;const headers=new Headers(init.headers);if(headers.get('if-none-match')==='"fixture-7"')return new Response(null,{status:304});
    const r=response();r.headers.set('etag','"fixture-7"');return r;
  });
  const first=await acquisition.lookup(request,policy,context());assert.ok(first.validator);assert.equal(calls,1);
  const previous={validator:first.validator,passages:first.passages};
  const second=await acquisition.lookup(request,policy,{...context(),previous});assert.equal(calls,2);assert.equal(second.receipt.bytes,0);assert.equal(second.coverage.complete,false);assert.equal(second.coverage.checkedThrough,null);assert.deepEqual(second.passages,first.passages);
  const third=await acquisition.lookup({...request,spoilerBoundary:'premise'},policy,{...context(),previous});assert.ok(third.receipt.bytes>0);assert.equal(third.passages.length,1);
  const fourth=await acquisition.lookup(request,grant,{...context(),previous});assert.ok(fourth.receipt.bytes>0);assert.equal(fourth.validator,undefined);
});

test('R1/R2 held-out non-game catalog uses identical transport, deadline and source checks',async()=>{
  const science={topicRef:'history-b',edition:'published-history',publicTerms:'Synthetic bridge history',pageTitle:'Synthetic bridge history',sections:[{heading:'History',spoilerClass:'premise' as const}]};
  const input={...request,topicRef:science.topicRef,edition:science.edition,publicTerms:science.publicTerms,spoilerBoundary:'premise' as const};
  const policy={...grant,approvedTopics:[science.topicRef]};let dispatched=0;
  const provider=new ResearchAcquisition([science],async(url)=>{assert.equal(url.searchParams.get('titles'),science.pageTitle);return response(science.pageTitle,'== History ==\nThe fictional bridge opened in 1920.\n== History ==\nDuplicate heading.');});
  const result=await provider.lookup(input,policy,{...context(),onDispatch:()=>{dispatched++;}});assert.equal(result.receipt.reads,1);assert.deepEqual(result.passages,[]);assert.equal(dispatched,1);
  const expired=await provider.lookup({...input,deadlineAt:'2000-01-01T00:00:00Z'},policy,context());assert.equal(expired.receipt.reads,0);
  const valid=new ResearchAcquisition([science],async()=>response(science.pageTitle,'== History ==\nThe fictional bridge opened in 1920.'));
  assert.equal((await valid.lookup(input,policy,context())).passages[0]?.text,'The fictional bridge opened in 1920.');
  const timeout=new ResearchAcquisition([science],async()=>new Promise(()=>{}));
  const timed=await timeout.lookup(input,{...policy,bounds:{readMs:10}},context());assert.equal(timed.receipt.reads,1);assert.equal(timed.receipt.outcome,'unavailable');assert.deepEqual(timed.passages,[]);
});

test('No owner UA or live egress default; trusted explicit fixture identity only',async()=>{
  const denied=await new ResearchAcquisition([topic]).lookup(request,grant,context());assert.equal(denied.receipt.outcome,'denied');assert.equal(denied.receipt.reads,0);
  let calls=0;const fixture:ResearchRead=async(_url,init)=>{calls++;assert.equal(new Headers(init.headers).get('user-agent'),'LifestreamResearchFixture/1.0 (synthetic fixture)');return response();};
  const result=await new ResearchAcquisition([topic],fixture).lookup(request,grant,context());assert.equal(result.receipt.reads,1);assert.equal(calls,1);
  assert.equal((await new ResearchAcquisition([topic],fixture,'invalid\nidentity').lookup(request,grant,context())).receipt.reads,0);assert.equal(calls,1);
});

test('A7 nested sections, inline footnote, rejected markup, missing and budget gaps are explicit',async()=>{
  const configured={...topic,sections:[...topic.sections,{heading:'Missing',spoilerClass:'full' as const}]};
  const body='== Premise ==\nPremise only.\n== Plot ==\n{{Main|Other}}\n=== Setting ===\nThe sky is clear.\n\nOne premise{{efn|footnote}} survives.\n\n{{Unfamiliar}} Lost paragraph.\n\n=== Story ===\nA long ending survives.\n== Other ==\nNo disclosure.';
  const acquisition=new ResearchAcquisition([configured],async()=>response(topic.pageTitle,body));
  const full=await acquisition.lookup(request,grant,context());assert.deepEqual(full.passages.map(p=>p.text),['Premise only.','The sky is clear.\n\nOne premise survives.\n\nA long ending survives.']);assert.equal(full.sectionCoverage[1]?.nestedHeadings,2);assert.equal(full.sectionCoverage[1]?.omittedParagraphs,2);assert.equal(full.sectionCoverage[2]?.status,'missing');assert.ok(full.gaps.some(g=>g.includes('omitted 2 paragraphs')));
  const budget=await acquisition.lookup(request,{...grant,bounds:{passageBytes:35}},context());assert.notEqual(budget.sectionCoverage[1]?.overBudgetParagraphs,0);assert.ok(budget.gaps.some(g=>g.includes('over byte budget')));
  const safe=await new ResearchAcquisition([{...topic,sections:[{heading:'Plot',spoilerClass:'premise'},{heading:'Story',spoilerClass:'full'}]}],async()=>response(topic.pageTitle,body)).lookup({...request,spoilerBoundary:'premise'},grant,context());assert.ok(!safe.passages.some(p=>p.text.includes('ending')));assert.equal(safe.sectionCoverage[0]?.excludedHeadings,2);assert.equal(safe.sectionCoverage[0]?.excludedBySpoiler,2);
});

test('B5 premise parent cannot disclose unclassified nested endings; explicit premise child stays eligible only outside excluded subtrees',async()=>{
  const approved:ResearchTopic={...topic,sections:[{heading:'Synopsis',spoilerClass:'premise'},{heading:'Setting',spoilerClass:'premise'},{heading:'Epilogue',spoilerClass:'full'}]};
  const body='== Synopsis ==\nA synthetic traveler begins.\n\n=== Setting ===\nApproved landscape.\n\n=== Ending ===\nUnclassified ending reveal.\n\n==== Outcome ====\nNested ending reveal.\n\n=== Epilogue ===\nExplicit full reveal.\n== Reception ==\nNot selected.';
  const input={...request,spoilerBoundary:'premise' as const};const acquisition=new ResearchAcquisition([approved],async()=>response(topic.pageTitle,body));
  const safe=await acquisition.lookup(input,grant,context());assert.deepEqual(safe.passages.map(p=>[p.locator,p.text]),[['Synopsis','A synthetic traveler begins.'],['Setting','Approved landscape.']]);assert.equal(safe.sectionCoverage[0]?.excludedHeadings,4);assert.equal(safe.sectionCoverage[0]?.excludedBySpoiler,3);assert.ok(safe.gaps.some(g=>g.includes('3 withheld by premise-only classification')));assert.ok(!JSON.stringify(safe).includes('ending reveal'));
  const edited='== Synopsis ==\nA synthetic traveler begins.\n=== New unclassified material ===\nHidden text.\n==== Setting ====\nMoved approved heading now inside hidden subtree.\n=== Epilogue ===\nExplicit full reveal.';
  const moved=await new ResearchAcquisition([approved],async()=>response(topic.pageTitle,edited)).lookup(input,grant,context());assert.deepEqual(moved.passages.map(p=>p.text),['A synthetic traveler begins.']);assert.equal(moved.sectionCoverage[1]?.status,'blocked');assert.ok(moved.gaps.some(g=>g.includes('subtree not approved')));
  const full=await new ResearchAcquisition([{...approved,sections:[{heading:'Synopsis',spoilerClass:'full'}]}],async()=>response(topic.pageTitle,body)).lookup(request,grant,context());assert.ok(full.passages[0]?.text.includes('Nested ending reveal.'));
});

test('B5 old extraction validator cannot revalidate previously leaked premise text',async()=>{
  const approved:ResearchTopic={...topic,sections:[{heading:'Synopsis',spoilerClass:'premise'}]};const policy={...grant,rights:{...grant.rights,retain:'passages' as const}};const input={...request,spoilerBoundary:'premise' as const};
  const url=new URL('https://en.wikipedia.org/w/api.php');url.search=new URLSearchParams({action:'query',prop:'revisions',titles:topic.pageTitle,rvprop:'ids|timestamp|content',rvslots:'main',rvlimit:'1',format:'json',formatversion:'2'}).toString();
  const previousKey=createHash('sha256').update(JSON.stringify([url.href,input.scopeKey,policy.policyRevision,policy.rights,input.edition,null,approved.sections])).digest('hex');
  const text='Previously leaked ending reveal.';const oldPassage={sourceId:'mediawiki:en:42',sourceRevisionId:'mediawiki:en:42:7',sourceFamily:'wikipedia-en',title:topic.pageTitle,canonicalUrl:'https://en.wikipedia.org/wiki/Example',revisionUrl:'https://en.wikipedia.org/w/index.php?oldid=7',locator:'Synopsis',edition:input.edition,language:'en' as const,retrievedAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',rights:policy.rights,text,digest:createHash('sha256').update(text).digest('hex'),attribution:'Synthetic fixture',spoilerClass:'premise' as const};
  let reads=0;const adapter=new ResearchAcquisition([approved],async(_url,init)=>{reads++;assert.equal(new Headers(init.headers).has('if-none-match'),false);const r=response(topic.pageTitle,'== Synopsis ==\nSafe introductory premise.\n=== Ending ===\nPreviously leaked ending reveal.');r.headers.set('etag','"new"');return r;});
  const result=await adapter.lookup(input,policy,{...context(),previous:{validator:{representationKey:previousKey,sourceRevisionId:oldPassage.sourceRevisionId,etag:'"old"'},passages:[oldPassage]}});assert.equal(reads,1);assert.deepEqual(result.passages.map(p=>p.text),['Safe introductory premise.']);assert.notEqual(result.validator?.representationKey,previousKey);
});

test('A6 different scope runs independently; identical same-scope subscribers share one read and do not cancel each other',async()=>{
  const pending:Array<(value:Response)=>void>=[];let dispatches=0;const acquisition=new ResearchAcquisition([topic],async()=>new Promise(resolve=>pending.push(resolve)));
  const firstController=new AbortController();const a=acquisition.lookup(request,grant,{signal:firstController.signal,current:()=>true,onDispatch:()=>{dispatches++;}});
  const duplicate=acquisition.lookup(request,grant,{...context(),onDispatch:()=>{dispatches++;}});
  const other=acquisition.lookup({...request,scopeKey:'other-scope'},{...grant,scopeKey:'other-scope'},context());
  assert.equal(pending.length,2);assert.equal(dispatches,2);firstController.abort();const stopped=await a;assert.equal(stopped.receipt.outcome,'cancelled');
  pending[1]!(response());const independent=await other;assert.equal(independent.receipt.outcome,'partial');assert.notEqual(independent.receipt.lookupId,stopped.receipt.lookupId);
  pending[0]!(response());const joined=await duplicate;assert.equal(joined.receipt.outcome,'partial');assert.equal(joined.receipt.lookupId,stopped.receipt.lookupId);assert.equal(joined.receipt.coalesced,true);assert.equal(pending.length,2);
});
test('explicit performer credits are a bounded extraction cleanup, not a dropped narrative event',async()=>{
  const body='== Premise ==\nThe archive opens.\n== Plot ==\nAster (voiced by Mira Lane) enters the hall. Aster (the elder) delivers the records. A post-credits scene depicts the archive reopening.';
  const result=await new ResearchAcquisition([topic],async()=>response(topic.pageTitle,body)).lookup(request,grant,context());
  assert.equal(result.passages.find(p=>p.locator==='Plot')?.text,'Aster enters the hall. Aster (the elder) delivers the records. A post-credits scene depicts the archive reopening.');
  const coverage=result.sectionCoverage.find(c=>c.heading==='Plot')!;
  assert.equal(coverage.status,'included');assert.equal(coverage.omittedParagraphs,0);assert.equal(coverage.omittedMarkup,1);
});
test('v3 projection never revalidates a v2 representation but retains immutable source revision identity',async()=>{
  assert.equal(MEDIAWIKI_EXTRACTOR_REVISION,'mediawiki-section-v3');
  assert.equal(reviewedPremiseExtractor('mediawiki-section-v2'),true);
  assert.equal(reviewedPremiseExtractor(MEDIAWIKI_EXTRACTOR_REVISION),true);
  for(const unsafe of [undefined,'mediawiki-section-v1','grounded-atomic-v1'])assert.equal(reviewedPremiseExtractor(unsafe),false);
  const policy={...grant,rights:{...grant.rights,retain:'passages' as const}};
  const approved:ResearchTopic={...topic,sections:[{heading:'Plot',spoilerClass:'full'}]};
  const input={...request};
  const url=new URL('https://en.wikipedia.org/w/api.php');url.search=new URLSearchParams({action:'query',prop:'revisions',titles:topic.pageTitle,rvprop:'ids|timestamp|content',rvslots:'main',rvlimit:'1',format:'json',formatversion:'2'}).toString();
  const previousKey=createHash('sha256').update(JSON.stringify(['mediawiki-section-v2',url.href,input.scopeKey,policy.policyRevision,policy.rights,input.edition,null,input.spoilerBoundary,approved.sections])).digest('hex');
  const oldText='Aster (voiced by Mira Lane) enters the hall.';
  const oldPassage={sourceId:'mediawiki:en:42',sourceRevisionId:'mediawiki:en:42:7',sourceFamily:'wikipedia-en',title:topic.pageTitle,canonicalUrl:'https://en.wikipedia.org/wiki/Final_Fantasy_VII',revisionUrl:'https://en.wikipedia.org/w/index.php?oldid=7',locator:'Plot',edition:input.edition,language:'en' as const,retrievedAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',rights:policy.rights,text:oldText,digest:createHash('sha256').update(oldText).digest('hex'),attribution:'Synthetic fixture',spoilerClass:'full' as const};
  let reads=0;
  const adapter=new ResearchAcquisition([approved],async(_url,init)=>{
    reads++;const headers=new Headers(init.headers);
    if(reads===1)assert.equal(headers.has('if-none-match'),false);
    else {assert.equal(headers.get('if-none-match'),'"new"');return new Response(null,{status:304});}
    const r=response(topic.pageTitle,'== Plot ==\n'+oldText);r.headers.set('etag','"new"');return r;
  });
  const result=await adapter.lookup(input,policy,{...context(),previous:{validator:{representationKey:previousKey,sourceRevisionId:oldPassage.sourceRevisionId,etag:'"old"'},passages:[oldPassage]}});
  const current=result.passages[0]!;
  assert.equal(current.sourceRevisionId,oldPassage.sourceRevisionId);
  assert.equal(current.revisionUrl,oldPassage.revisionUrl);
  assert.equal(current.text,'Aster enters the hall.');
  assert.equal(current.digest,createHash('sha256').update(current.text).digest('hex'));
  assert.notEqual(current.digest,oldPassage.digest);assert.notEqual(result.validator?.representationKey,previousKey);
  const reused=await adapter.lookup(input,policy,{...context(),previous:{validator:result.validator!,passages:result.passages}});
  assert.equal(reads,2);assert.deepEqual(reused.passages,result.passages);
});

test('requested temporal extraction preserves exact nested calendar headings with revision evidence',async()=>{
 const civic={...topic,topicRef:'fixture-river',edition:'current',publicTerms:'River Council',pageTitle:'2026 River Council chronology',jurisdiction:'River Council',sections:[{heading:'Events',spoilerClass:'full' as const}]};
 const text='== Events ==\n=== January 1 ===\nThe council opened the hall.\n=== 2025 ===\n==== January 2 ====\nThe council closed the old hall.\n=== January 3 ===\nThe council approved the timetable.';
 const result=await new ResearchAcquisition([civic],async()=>response(civic.pageTitle,text)).lookup({...request,topicRef:civic.topicRef,edition:civic.edition,publicTerms:civic.publicTerms,interval:{from:'2026-01-01',through:'2026-12-01',jurisdiction:civic.jurisdiction}},{...grant,approvedTopics:[civic.topicRef]},context());
 assert.equal(result.passages.length,1);const admitted=result.passages[0]!;assert.ok(admitted.text.includes('=== January 1 ==='));assert.ok(admitted.text.includes('=== 2025 ==='));assert.ok(admitted.text.includes('==== January 2 ===='));assert.ok(admitted.text.includes('=== January 3 ==='));assert.equal(admitted.digest,createHash('sha256').update(admitted.text).digest('hex'));assert.equal(result.coverage.checkedThrough,null);
});
