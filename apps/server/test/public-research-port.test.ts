import assert from "node:assert/strict";
import test from "node:test";
import {createPublicResearchJob,type PublicResearchAdmission,type PublicResearchGrant,type PublicResearchContext,type PublicResearchProvider,type PublicSubject,type PublicArea,type PublicSearchWire,type PublicRetrievalWire,type PublicReadLimits} from "../src/runtime/public-research-port.ts";

const now=Date.parse("2026-12-03T12:00Z");
const origin="https://search.example.test";
const venueOrigin="https://venue.example.test";
const source={sourceId:"synthetic-venue-listing",origin:venueOrigin,canonicalUrl:venueOrigin+"/concerts/game-orchestra"};
const subject:PublicSubject={ref:"music",terms:"Orchestral game music",domain:"culture"};
const area:PublicArea={ref:"metro",label:"Example Metro"};
const admission:PublicResearchAdmission={scopeKey:"synthetic-owner-scope",policyRevision:"revision-one",subjectRef:subject.ref,areaRef:area.ref,deadlineAt:now+8000};
const grant:PublicResearchGrant={scopeKey:admission.scopeKey,policyRevision:admission.policyRevision,mode:"approvedTopics",
  approvedTopics:[subject.ref],approvedAreas:[area.ref],allowedOrigins:[origin,venueOrigin],
  rights:{policyRef:"synthetic-rights",licenseUrl:"https://license.example.test/terms",use:"passages",retain:"none"}};
const searchWire:PublicSearchWire={complete:true,results:[{...source,token:"venue-result-1",title:"Example Orchestra",snippet:"Tickets open tomorrow."}]};
const retrievalWire:PublicRetrievalWire={...source,complete:true,revision:"listing-r7",updatedAt:now-60000,
  title:"Example Orchestra at the venue",evidence:"Tickets open 10 a.m. local time tomorrow.",conflicting:false};
const encode=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value));
function fixture(options:{search?:()=>unknown;retrieve?:()=>unknown;context?:Partial<PublicResearchContext>;grant?:PublicResearchGrant;request?:PublicResearchAdmission;catalog?:PublicSubject[];areas?:PublicArea[]}={}){
  const calls:{kind:string;input:unknown;maxBytes:number;deadlineAt:number}[]=[];
  const signal=new AbortController();
  const context:PublicResearchContext={signal:signal.signal,current:()=>true,sourceAllowed:()=>true,now:()=>now,...options.context};
  const provider:PublicResearchProvider={origin,async search(query,b){calls.push({kind:"search",input:query,maxBytes:b.maxBytes,deadlineAt:b.deadlineAt});return encode(options.search?options.search():searchWire);},
    async retrieve(ref,b){calls.push({kind:"retrieve",input:ref,maxBytes:b.maxBytes,deadlineAt:b.deadlineAt});return encode(options.retrieve?options.retrieve():retrievalWire);}};
  const job=createPublicResearchJob(options.request??admission,options.grant??grant,options.catalog??[subject],options.areas??[area],provider,context);
  return {job,calls,signal};
}

test("explicit public catalog search discovers a previously unknown venue; retrieval carries attributed evidence, not coverage",async()=>{
  const {job,calls}=fixture();
  const found=await job.search();
  assert.equal(found.outcome,"partial");
  assert.equal(found.reason,"searchReferencesOnly");
  assert.equal(found.coverage,"notEstablished");
  assert.equal(found.value?.[0]?.verification,"snippetOnly");
  assert.deepEqual(calls[0]?.input,{terms:subject.terms,area:area.label});
  const hit=found.value![0]!;
  const retrieved=await job.retrieve(hit.ref);
  assert.equal(retrieved.outcome,"complete");
  assert.equal(retrieved.coverage,"notEstablished");
  assert.equal(retrieved.providerOrigin,origin);
  assert.equal(retrieved.policyRevision,grant.policyRevision);
  assert.equal(retrieved.value?.source.canonicalUrl,source.canonicalUrl);
  assert.equal(retrieved.value?.revision,retrievalWire.revision);
  assert.equal(retrieved.value?.retrievedAt,now);
  assert.equal(retrieved.value?.excerpt,retrievalWire.evidence);
  assert.equal(retrieved.value?.rights.retain,"none");
  assert.equal(retrieved.value?.digest?.length,64);
  assert.deepEqual(calls[1]?.input,{origin:venueOrigin,token:"venue-result-1"});
  assert.equal(retrieved.reads,2);
  assert.ok(calls[1]!.maxBytes<calls[0]!.maxBytes);
  assert.equal(JSON.stringify(calls).includes(admission.scopeKey),false);
});

test("only issued reference identity may retrieve; current source exclusion and mismatched response are not verification",async()=>{
  let allowed=true;
  const {job,calls}=fixture({context:{sourceAllowed:()=>allowed}});
  const hit=(await job.search()).value![0]!;
  assert.equal((await job.retrieve({...hit.ref})).reason,"sourceDenied");
  assert.equal((await fixture().job.retrieve(hit.ref)).reason,"sourceDenied");
  allowed=false;
  assert.equal((await job.retrieve(hit.ref)).reason,"sourceDenied");
  assert.equal(calls.length,1);
  const mismatch=fixture({retrieve:()=>({...retrievalWire,sourceId:"different-listing"})});
  const otherHit=(await mismatch.job.search()).value![0]!;
  assert.equal((await mismatch.job.retrieve(otherHit.ref)).reason,"sourceIdentityUnconfirmed");
  const excluded=fixture({context:{sourceAllowed:()=>false}});
  assert.deepEqual((await excluded.job.search()).value,[]);
});

test("scope, topic, area, expiry, revocation and private context denial occur before any provider call",async()=>{
  for(const opts of [
    {request:{...admission,scopeKey:"unapproved"}},
    {request:{...admission,policyRevision:"old"}},
    {request:{...admission,subjectRef:"unapproved"}},
    {request:{...admission,areaRef:"unapproved"}},
    {request:{...admission,deadlineAt:now}},
    {request:{...admission,mailContext:"private synthetic context"}},
    {grant:{...grant,mode:"providedOnly" as const}},
    {grant:{...grant,approvedAreas:[]}},
    {grant:{...grant,allowedOrigins:[venueOrigin]}},
    {catalog:[{...subject,terms:"unapproved@example.test"}]},
    {areas:[{...area,label:"3 precise address"}]},
    {context:{current:()=>false}},
  ]){
    const {job,calls}=fixture(opts);
    assert.equal((await job.search()).outcome,"denied");
    assert.equal(calls.length,0);
  }
  const noArea=fixture({request:{...admission,areaRef:null}});
  await noArea.job.search();
  assert.deepEqual(noArea.calls[0]?.input,{terms:subject.terms,area:null});
});

test("aggregate maximum four requests and tighter existing request and byte ceilings win",async()=>{
  const {job,calls}=fixture({grant:{...grant,bounds:{reads:100}}});
  const hit=(await job.search()).value![0]!;
  for(let i=0;i<3;i++)assert.equal((await job.retrieve(hit.ref)).outcome,"complete");
  assert.equal((await job.search()).reason,"budgetExhausted");
  assert.equal(calls.length,4);
  const tighter=fixture({grant:{...grant,bounds:{reads:1}}});
  const ref=(await tighter.job.search()).value![0]!.ref;
  assert.equal((await tighter.job.retrieve(ref)).reason,"budgetExhausted");
  assert.equal(tighter.calls.length,1);
  const bytes=fixture({grant:{...grant,bounds:{bytes:1}}});
  assert.equal((await bytes.job.search()).reason,"byteBudgetExceeded");
  assert.equal((await bytes.job.search()).reason,"budgetExhausted");
  assert.equal(bytes.calls.length,1);
});

test("conflict, incomplete search/retrieval, missing revision and references-only rights remain truthful",async()=>{
  const empty=fixture({search:()=>({complete:true,results:[]})});
  const noResults=await empty.job.search();
  assert.equal(noResults.outcome,"partial");
  assert.equal(noResults.coverage,"notEstablished");
  for(const [change,reason] of [[{conflicting:true},"conflictingSourceEvidence"],[{complete:false},"incompleteSourceRead"],[{revision:null},"sourceMetadataIncomplete"]] as const){
    const {job}=fixture({search:()=>({...searchWire,complete:false}),retrieve:()=>({...retrievalWire,...change})});
    const found=await job.search();
    assert.equal(found.reason,"incompleteSearch");
    const retrieved=await job.retrieve(found.value![0]!.ref);
    assert.equal(retrieved.outcome,"partial");
    assert.equal(retrieved.reason,reason);
  }
  const rights={...grant.rights,use:"referencesOnly" as const,retain:"references" as const};
  const refs=fixture({grant:{...grant,rights},search:()=>({complete:true,results:[{...source,token:"venue-result-1",title:"Example Orchestra"}]}),retrieve:()=>({...retrievalWire,evidence:null})});
  const hit=(await refs.job.search()).value![0]!;
  assert.equal(hit.snippet,null);
  const evidence=await refs.job.retrieve(hit.ref);
  assert.equal(evidence.outcome,"complete");
  assert.equal(evidence.value?.excerpt,null);
});

test("revocation and expired result withhold data; concurrent and cancelled calls never grow work",async()=>{
  let current=true;
  const revoked=fixture({context:{current:()=>current},search:()=>{current=false;return searchWire;}});
  const result=await revoked.job.search();
  assert.equal(result.outcome,"denied");
  assert.equal(result.value,null);
  assert.equal((await revoked.job.search()).outcome,"denied");
  assert.equal(revoked.calls.length,1);
  let t=now;
  const expired=fixture({context:{now:()=>t},search:()=>{t=now+8000;return searchWire;}});
  assert.equal((await expired.job.search()).outcome,"denied");
  const concurrent=fixture();
  const first=concurrent.job.search();
  assert.equal((await concurrent.job.search()).reason,"busy");
  assert.equal((await first).outcome,"partial");
  assert.equal(concurrent.calls.length,1);
  let calls=0;
  const abort=new AbortController();
  const hanging:PublicResearchProvider={origin,search(_query,b:PublicReadLimits){calls++;assert.ok(b.deadlineAt<=now+4000);return new Promise(()=>{});},async retrieve(){throw new Error("not used");}};
  const job=createPublicResearchJob(admission,grant,[subject],[area],hanging,{signal:abort.signal,current:()=>true,sourceAllowed:()=>true,now:()=>now});
  const pending=job.search();
  abort.abort();
  assert.equal((await pending).outcome,"denied");
  assert.equal((await job.search()).outcome,"denied");
  assert.equal(calls,1);
});

test("adapter failure is charged with no retry; timed out unresolved work closes the job",async()=>{
  const failed=fixture({search:()=>{throw new Error("synthetic unavailable");}});
  const r=await failed.job.search();
  assert.equal(r.outcome,"failure");
  assert.equal(r.reads,1);
  assert.equal(failed.calls.length,1);
  let calls=0;
  const hanging:PublicResearchProvider={origin,search(_query,b){calls++;assert.equal(b.deadlineAt,now+1);return new Promise(()=>{});},async retrieve(){throw new Error("not used");}};
  const job=createPublicResearchJob(admission,{...grant,bounds:{readMs:1}},[subject],[area],hanging,
    {signal:new AbortController().signal,current:()=>true,sourceAllowed:()=>true,now:()=>now});
  assert.equal((await job.search()).outcome,"failure");
  assert.equal((await job.search()).reason,"priorReadUnresolved");
  assert.equal(calls,1);
});