import assert from "node:assert/strict";
import test from "node:test";
import {createMailboxObservationJob,reviewPrivateMailboxThread,sameMailboxScope,sameMailboxThread,type MailboxScope,type MailboxAdmission,type MailboxGrant,type MailboxContext,type MailboxObservationProvider,type MailboxReadInput,type MailboxReadLimits,type MailboxPageWire,type MailboxMessage,type PrivateMailboxThread,type VerifiedMailboxFact,type ThreadReviewContext,type ThreadReceipt} from "../src/runtime/mailbox-observation-port.ts";

const now=Date.parse("2026-12-03T12:00Z");
const scope:MailboxScope={ownerRef:"owner-synthetic",assistantRef:"assistant-synthetic",relationshipRef:"consulting-synthetic",
  accountRef:"account-synthetic",folderRef:"inbox-synthetic",policyRevision:"mail-policy-one"};
const admission:MailboxAdmission={...scope,cursor:"cursor-initial",deadlineAt:now+8000};
const grant:MailboxGrant={...scope,enabled:true,cursor:admission.cursor,custody:{policyRef:"custody-synthetic",use:"evidence",retain:"none"}};
const request:MailboxMessage={messageRef:"message-a",revision:"message-a-r1",sequence:1,receivedAt:now-60000,
  sourceRef:"synthetic-source-a",evidence:"Could you confirm the sample rehearsal time by noon tomorrow?"};
const reply:MailboxMessage={messageRef:"message-b",revision:"message-b-r1",sequence:2,receivedAt:now-1000,
  sourceRef:"synthetic-source-b",evidence:"Confirmation received; no response needed."};
const thread={threadRef:"thread-synthetic",revision:"thread-r1",messages:[request]};
const page=(input:MailboxReadInput,overrides:Partial<MailboxPageWire>={}):MailboxPageWire=>({...input,complete:true,caughtUp:true,nextCursor:"cursor-next",threads:[thread],...overrides});
const encode=(v:unknown)=>new TextEncoder().encode(JSON.stringify(v));
function fixture(options:{admission?:MailboxAdmission;grant?:MailboxGrant;context?:Partial<MailboxContext>;response?:(input:MailboxReadInput,limits:MailboxReadLimits)=>unknown}={}){
  const calls:{input:MailboxReadInput;maxBytes:number;maxRecords:number;deadlineAt:number;use:string}[]=[];
  const abort=new AbortController();
  const context:MailboxContext={signal:abort.signal,current:()=>true,sourceAllowed:()=>true,now:()=>now,...options.context};
  const provider:MailboxObservationProvider={async readPage(input,limits){
    calls.push({input,maxBytes:limits.maxBytes,maxRecords:limits.maxRecords,deadlineAt:limits.deadlineAt,use:limits.use});
    return encode(options.response?options.response(input,limits):page(input));
  }};
  const job=createMailboxObservationJob(options.admission??admission,options.grant??grant,provider,context);
  return {job,calls,abort};
}
const facts=(message:MailboxMessage,kind:VerifiedMailboxFact["kind"]="directRequest",deadlineAt:number|null=now+86400000,resolves:VerifiedMailboxFact["resolves"]=null):VerifiedMailboxFact=>
  ({messageRef:message.messageRef,revision:message.revision,sourceRef:message.sourceRef,kind,deadlineAt,resolves});
const reviewCtx=(t:PrivateMailboxThread):ThreadReviewContext=>({scope:t.scope,cursor:t.cursor,threadRevision:t.revision,now,sourceValidUntil:now+60000,current:true,factsComplete:true});
const observed=async()=> (await fixture().job.readPage()).threads[0]!;

test("read-only page binds exact mailbox scope and returns private revision/cursor custody, not account coverage",async()=>{
  const {job,calls}=fixture();
  const result=await job.readPage();
  assert.equal(result.outcome,"complete");
  assert.equal(result.coverage,"pageOnly");
  assert.deepEqual(result.scope,scope);
  assert.deepEqual(result.cursorAdvance,{from:admission.cursor,to:"cursor-next",caughtUp:true});
  assert.deepEqual(calls[0]?.input,{accountRef:scope.accountRef,folderRef:scope.folderRef,cursor:admission.cursor});
  assert.equal(JSON.stringify(calls).includes(scope.ownerRef),false);
  assert.equal(JSON.stringify(calls).includes(scope.relationshipRef),false);
  assert.equal(result.threads[0]?.messages[0]?.sourceRef,request.sourceRef);
  assert.equal(result.threads[0]?.messages[0]?.evidence,request.evidence);
  assert.equal(result.threads[0]?.custody.retain,"none");
  assert.equal((await job.readPage()).reason,"caughtUp");
  assert.equal(calls.length,1);
  assert.deepEqual(Object.keys(job),["readPage"]);
});

test("authority independent of public mode; every exact owner/account/folder/relationship/version/cursor fence precedes provider",async()=>{
  for(const key of ["ownerRef","assistantRef","relationshipRef","accountRef","folderRef","policyRevision","cursor"] as const){
    const f=fixture({admission:{...admission,[key]:"other-synthetic"}});
    assert.equal((await f.job.readPage()).reason,"scopeDenied");
    assert.equal(f.calls.length,0);
  }
  for(const f of [
    fixture({grant:{...grant,enabled:false}}),
    fixture({grant:{...grant,enabled:false,...{publicMode:"approvedTopics"}}}),
    fixture({context:{current:()=>false}}),
    fixture({admission:{...admission,deadlineAt:now}}),
    fixture({admission:{...admission,...{publicQuery:"synthetic private query"}}}),
  ]){
    assert.equal((await f.job.readPage()).outcome,"denied");
    assert.equal(f.calls.length,0);
  }
  const privateOnly=fixture({grant:{...grant,...{publicMode:"off"}}});
  assert.equal((await privateOnly.job.readPage()).outcome,"complete");
});

test("partial/malformed/excluded/mismatched page never publishes private evidence or cursor",async()=>{
  const cases=[
    {response:(i:MailboxReadInput)=>page(i,{complete:false}),reason:"pageIncomplete"},
    {response:(i:MailboxReadInput)=>page(i,{accountRef:"other-account"}),reason:"responseScopeMismatch"},
    {response:(i:MailboxReadInput)=>page(i,{folderRef:"other-folder"}),reason:"responseScopeMismatch"},
    {response:(i:MailboxReadInput)=>page(i,{cursor:"wrong-cursor"}),reason:"responseScopeMismatch"},
    {response:(i:MailboxReadInput)=>page(i,{threads:[thread,thread]}),reason:"invalidThread"},
    {response:(i:MailboxReadInput)=>({...page(i),ownerRef:"unexpected-owner"}),reason:"invalidPage"},
    {response:(i:MailboxReadInput)=>page(i,{threads:[{...thread,messages:[request,{...reply,sequence:1}]}]}),reason:"invalidMessage"},
    {response:(i:MailboxReadInput)=>page(i,{threads:[{...thread,messages:[{...request,receivedAt:now+1}]}]}),reason:"invalidMessage"},
    {response:(i:MailboxReadInput)=>page(i,{threads:[{...thread,messages:[{...request,revision:""}]}]}),reason:"invalidMessage"},
    {response:(i:MailboxReadInput)=>page(i,{caughtUp:false,nextCursor:i.cursor!}),reason:"cursorDidNotAdvance"},
  ];
  for(const entry of cases){
    const {job,calls}=fixture({response:entry.response});
    const result=await job.readPage();
    assert.equal(result.reason,entry.reason);
    assert.equal(result.cursorAdvance,null);
    assert.deepEqual(result.threads,[]);
    assert.equal((await job.readPage()).reason,"priorReadIncomplete");
    assert.equal(calls.length,1);
  }
  const excluded=fixture({context:{sourceAllowed:(_t,_m,_r,s)=>s!==request.sourceRef}});
  const result=await excluded.job.readPage();
  assert.equal(result.reason,"sourceDenied");
  assert.deepEqual(result.threads,[]);
  assert.equal(result.cursorAdvance,null);
});

test("explicit paging deduplicates exact revisions, detects conflicting bytes, and never advances repeated cursors",async()=>{
  let index=0;
  const f=fixture({response:i=>page(i,{nextCursor:"cursor-"+(++index),caughtUp:index===3})});
  const one=await f.job.readPage(),two=await f.job.readPage(),three=await f.job.readPage();
  assert.equal(one.threads.length,1);
  assert.equal(two.threads.length,0);
  assert.equal(three.threads.length,0);
  assert.equal(two.cursorAdvance?.from,"cursor-1");
  assert.equal(three.cursorAdvance?.to,"cursor-3");
  assert.deepEqual(f.calls.map(c=>c.input.cursor),[admission.cursor,"cursor-1","cursor-2"]);
  let step=0;
  const conflict=fixture({response:i=>page(i,{nextCursor:"cursor-"+(++step),caughtUp:false,
    threads:[step===1?thread:{...thread,messages:[{...request,evidence:"Different synthetic bytes under same revision"}]}]})});
  assert.equal((await conflict.job.readPage()).outcome,"complete");
  const inconsistent=await conflict.job.readPage();
  assert.equal(inconsistent.reason,"revisionContentConflict");
  assert.equal(inconsistent.cursorAdvance,null);
  assert.deepEqual(inconsistent.threads,[]);
});

test("finite shared pages, records, bytes, and custody restrictions",async()=>{
  let step=0;
  const many=fixture({grant:{...grant,bounds:{pages:100}},response:i=>page(i,{nextCursor:"cursor-"+(++step),caughtUp:false,threads:[]})});
  for(let i=0;i<4;i++)assert.equal((await many.job.readPage()).outcome,"complete");
  assert.equal((await many.job.readPage()).reason,"budgetExhausted");
  assert.equal(many.calls.length,4);
  const tighter=fixture({grant:{...grant,bounds:{pages:1}},response:i=>page(i,{caughtUp:false})});
  assert.equal((await tighter.job.readPage()).outcome,"complete");
  assert.equal((await tighter.job.readPage()).reason,"budgetExhausted");
  const recordBound=fixture({grant:{...grant,bounds:{records:1}}});
  assert.equal((await recordBound.job.readPage()).reason,"recordBudgetExceeded");
  const byteBound=fixture({grant:{...grant,bounds:{bytes:1}}});
  assert.equal((await byteBound.job.readPage()).reason,"byteBudgetExceeded");
  const referencesGrant:MailboxGrant={...grant,custody:{...grant.custody,use:"referencesOnly",retain:"references"}};
  const refs=fixture({grant:referencesGrant,response:i=>page(i,{threads:[{...thread,messages:[{...request,evidence:null}]}]})});
  assert.equal((await refs.job.readPage()).threads[0]?.messages[0]?.evidence,null);
  assert.equal(refs.calls[0]?.use,"referencesOnly");
  assert.equal((await fixture({grant:referencesGrant}).job.readPage()).reason,"invalidMessage");
});

test("revocation/expiry/cancellation/timeout withhold late data and never retry",async()=>{
  let valid=true;
  const revoked=fixture({context:{current:()=>valid},response:i=>{valid=false;return page(i);}});
  const result=await revoked.job.readPage();
  assert.equal(result.outcome,"denied");
  assert.equal(result.cursorAdvance,null);
  assert.deepEqual(result.threads,[]);
  assert.equal((await revoked.job.readPage()).outcome,"denied");
  let t=now;
  const expired=fixture({context:{now:()=>t},response:i=>{t=now+8000;return page(i);}});
  assert.equal((await expired.job.readPage()).reason,"noLongerCurrent");
  const concurrent=fixture();
  const active=concurrent.job.readPage();
  assert.equal((await concurrent.job.readPage()).reason,"busy");
  assert.equal((await active).outcome,"complete");
  const abort=new AbortController();
  let calls=0;
  const hanging:MailboxObservationProvider={readPage(){calls++;return new Promise(()=>{});}};
  const pending=createMailboxObservationJob(admission,grant,hanging,{signal:abort.signal,current:()=>true,sourceAllowed:()=>true,now:()=>now});
  const read=pending.readPage();abort.abort();
  assert.equal((await read).outcome,"denied");
  assert.equal((await pending.readPage()).outcome,"denied");
  const timeout=createMailboxObservationJob(admission,{...grant,bounds:{readMs:1}},hanging,{signal:new AbortController().signal,current:()=>true,sourceAllowed:()=>true,now:()=>now});
  assert.equal((await timeout.readPage()).outcome,"failure");
  assert.equal((await timeout.readPage()).reason,"priorReadIncomplete");
  assert.equal(calls,2);
});

test("pure review uses verified direct request evidence, never a promotional subject or urgent phrase",async()=>{
  const t=await observed();
  const c=reviewCtx(t);
  const r=reviewPrivateMailboxThread(t,[facts(request)],c,[]);
  assert.equal(r.disposition,"consider");
  assert.equal(r.authority,false);
  assert.deepEqual(r.requests,[{messageRef:request.messageRef,revision:request.revision,sourceRef:request.sourceRef,deadlineAt:now+86400000}]);
  const promotional={...t,messages:[{...request,evidence:"URGENT! Sample promotion"}]};
  assert.equal(reviewPrivateMailboxThread(promotional,[facts(request,"promotional",null)],c,[]).reason,"noVerifiedDirectRequest");
  assert.equal(reviewPrivateMailboxThread(t,[facts(request,"directRequest",null)],c,[]).requests[0]?.deadlineAt,null);
  assert.equal(reviewPrivateMailboxThread(t,[facts(request,"directRequest",now)],c,[]).reason,"deadlineNeedsFreshReview");
  assert.equal(reviewPrivateMailboxThread(t,[facts(request,"promotional",now+1)],c,[]).reason,"factViewIncomplete");
  assert.equal(reviewPrivateMailboxThread(t,[],c,[]).reason,"factViewIncomplete");
});

test("verified later resolving reply supersedes pending thread; missing or conflicting fact cannot reopen",async()=>{
  const t=await observed();
  const later={...t,revision:"thread-r2",messages:[request,reply],cursor:"cursor-later"};
  const resolution=facts(reply,"resolution",null,{messageRef:request.messageRef,revision:request.revision});
  assert.equal(reviewPrivateMailboxThread(later,[facts(request),resolution],reviewCtx(later),[]).reason,"explicitlyResolved");
  assert.equal(reviewPrivateMailboxThread(later,[facts(request)],reviewCtx(later),[]).reason,"factViewIncomplete");
  assert.equal(reviewPrivateMailboxThread(later,[facts(request),{...resolution,resolves:{messageRef:request.messageRef,revision:"wrong"}}],reviewCtx(later),[]).reason,"resolutionUnconfirmed");
  assert.equal(reviewPrivateMailboxThread(later,[facts(request),{...resolution,sourceRef:"wrong-source"}],reviewCtx(later),[]).reason,"factRevisionMismatch");
});

test("canonical identity, source currentness, expiry and prior receipts remain owner-local",async()=>{
  const t=await observed();
  const c=reviewCtx(t);
  const receipt:ThreadReceipt={scope:t.scope,threadRef:t.threadRef,revision:t.revision,cursor:t.cursor,requestRefs:[request]};
  assert.equal(reviewPrivateMailboxThread(t,[facts(request)],c,[receipt]).disposition,"duplicate");
  const changed={...t,revision:"thread-r2",cursor:"cursor-other"};
  assert.equal(reviewPrivateMailboxThread(changed,[facts(request)],reviewCtx(changed),[receipt]).reason,"requestAlreadyReviewed");
  assert.equal(reviewPrivateMailboxThread({...t,cursor:"other"},[facts(request)],c,[]).reason,"scopeOrRevisionNotCurrent");
  assert.equal(reviewPrivateMailboxThread(t,[facts(request)],{...c,current:false},[]).reason,"scopeOrRevisionNotCurrent");
  assert.equal(reviewPrivateMailboxThread(t,[facts(request)],{...c,sourceValidUntil:now},[]).reason,"sourceNotCurrent");
  assert.equal(reviewPrivateMailboxThread(t,[facts(request)],{...c,factsComplete:false},[]).reason,"factViewIncomplete");
  const unrelated={...receipt,scope:{...scope,relationshipRef:"personal-synthetic"}};
  assert.equal(sameMailboxThread(t,unrelated),false);
  assert.equal(reviewPrivateMailboxThread(t,[facts(request)],c,[unrelated]).disposition,"consider");
  const oldPolicy={...receipt,scope:{...scope,policyRevision:"old-policy"}};
  assert.equal(sameMailboxScope(t.scope,oldPolicy.scope),false);
  assert.equal(sameMailboxThread(t,oldPolicy),true);
  assert.equal(reviewPrivateMailboxThread(t,[facts(request)],c,[oldPolicy]).disposition,"duplicate");
  assert.equal(reviewPrivateMailboxThread(t,[facts(request)],c,[{...receipt,requestRefs:Array(129).fill(request)}]).reason,"factViewIncomplete");
});
