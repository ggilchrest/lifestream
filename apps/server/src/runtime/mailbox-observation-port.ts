import {createHash} from "node:crypto";

/** Private mailbox observation only. This port has no public-query, mutation,
 * delivery, credential, network, persistence or scheduler interface. */
export type MailboxScope = {
  ownerRef:string; assistantRef:string; relationshipRef:string;
  accountRef:string; folderRef:string; policyRevision:string;
};
export type MailboxAdmission = MailboxScope & {cursor:string|null; deadlineAt:number};
export type MailboxGrant = MailboxScope & {
  enabled:boolean; cursor:string|null;
  /** Exact current host custody/use decision, never inferred from mailbox access. */
  custody:{policyRef:string; use:"referencesOnly"|"evidence"; retain:"none"|"references"|"evidence"};
  bounds?:{pages?:number; records?:number; bytes?:number; evidenceBytes?:number; readMs?:number; totalMs?:number};
};
export type MailboxContext = {
  signal:AbortSignal;
  /** Host binds to authenticated scope, exact grant, current cursor reservation,
   * existing Discovery budget and source custody; cancellation on changes. */
  current:()=>boolean;
  sourceAllowed:(threadRef:string,messageRef:string,revision:string,sourceRef:string)=>boolean;
  now?:()=>number;
};
export type MailboxReadInput = {accountRef:string;folderRef:string;cursor:string|null};
export type MailboxReadLimits = {maxBytes:number;maxRecords:number;maxEvidenceBytes:number;use:MailboxGrant["custody"]["use"];deadlineAt:number;signal:AbortSignal};
/** Trusted composition supplies only an already configured read-only connector.
 * Connector must honor requested account/folder, byte/record/deadline limits and
 * cancellation before materializing a response; no store or mutation is defined. */
export interface MailboxObservationProvider {
  readPage(input:MailboxReadInput,limits:MailboxReadLimits):Promise<Uint8Array>;
}
export type MailboxMessage = {
  messageRef:string;revision:string;sequence:number;receivedAt:number;
  sourceRef:string;evidence:string|null;
};
export type MailboxThreadWire = {threadRef:string;revision:string;messages:readonly MailboxMessage[]};
export type MailboxPageWire = MailboxReadInput & {
  complete:boolean;caughtUp:boolean;nextCursor:string;threads:readonly MailboxThreadWire[];
};
export type PrivateMailboxThread = MailboxThreadWire & {
  scope:MailboxScope;observedAt:number;/** Page checkpoint; host must validate durable CAS/current source before review. */ cursor:string|null;
  custody:MailboxGrant["custody"];
};
export type MailboxObservation = {
  outcome:"complete"|"partial"|"denied"|"failure";reason:string;scope:MailboxScope;
  pages:number;records:number;bytes:number;threads:readonly PrivateMailboxThread[];
  /** A complete current page only; the host owns durable CAS/cursor progression. */
  cursorAdvance:{from:string|null;to:string;caughtUp:boolean}|null;
  coverage:"pageOnly"|"notEstablished";
};
export type MailboxObservationJob = {readPage:()=>Promise<MailboxObservation>};
const ref=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/u.test(v);
const cursor=(v:unknown):v is string|null=>v===null||(typeof v==="string"&&v.length>0&&v.length<=512&&/^[\x21-\x7e]+$/u.test(v));
const instant=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&Math.abs(v)<=8.64e15;
const record=(v:unknown):Record<string,unknown>|null=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
const onlyKeys=(value:Record<string,unknown>,keys:readonly string[])=>Object.keys(value).every(k=>keys.includes(k));
const cap=(v:number|undefined,max:number)=>v===undefined?max:Number.isSafeInteger(v)&&v>0?Math.min(v,max):0;
const scopeFields=["ownerRef","assistantRef","relationshipRef","accountRef","folderRef","policyRevision"] as const;
const copyScope=(s:MailboxScope):MailboxScope=>({ownerRef:s.ownerRef,assistantRef:s.assistantRef,relationshipRef:s.relationshipRef,
  accountRef:s.accountRef,folderRef:s.folderRef,policyRevision:s.policyRevision});
export function sameMailboxScope(a:MailboxScope,b:MailboxScope):boolean {
  return scopeFields.every(k=>a[k]===b[k]);
}
export function sameMailboxThread(a:Pick<PrivateMailboxThread,"scope"|"threadRef">,b:Pick<PrivateMailboxThread,"scope"|"threadRef">):boolean {
  // Current policy revision gates use, but does not create a new canonical thread.
  return a.threadRef===b.threadRef&&scopeFields.filter(k=>k!=="policyRevision").every(k=>a.scope[k]===b.scope[k]);
}
function validCustody(c:MailboxGrant["custody"]):boolean {
  return ref(c.policyRef)&&["referencesOnly","evidence"].includes(c.use)&&["none","references","evidence"].includes(c.retain)
    &&!(c.use==="referencesOnly"&&c.retain==="evidence");
}

/** One bounded host-admitted job; caller explicitly invokes each read. No authority
 * derives from a client/model, public source entitlement, or provider response.
 * Valid page advancement is transient; only the host may commit its cursor after
 * rechecking current grant, cursor CAS and retention policy. */
export function createMailboxObservationJob(admission:MailboxAdmission,grant:MailboxGrant,provider:MailboxObservationProvider,context:MailboxContext):MailboxObservationJob {
  const req=structuredClone(admission), auth=structuredClone(grant), scope=copyScope(req);
  const clock=context.now??Date.now, startedAt=clock(), read=provider.readPage.bind(provider);
  const limits={pages:cap(auth.bounds?.pages,4),records:cap(auth.bounds?.records,128),bytes:cap(auth.bounds?.bytes,512*1024),
    evidenceBytes:cap(auth.bounds?.evidenceBytes,24*1024),readMs:cap(auth.bounds?.readMs,4000),totalMs:cap(auth.bounds?.totalMs,8000)};
  const deadline=Math.min(req.deadlineAt,startedAt+limits.totalMs);
  const authorized=Object.keys(req).every(k=>[...scopeFields,"cursor","deadlineAt"].includes(k as never))
    &&scopeFields.every(k=>ref(req[k]))&&sameMailboxScope(req,auth)&&auth.enabled===true&&cursor(req.cursor)&&req.cursor===auth.cursor
    &&validCustody(auth.custody)&&instant(req.deadlineAt)&&instant(startedAt)&&Object.values(limits).every(n=>n>0);
  let next=req.cursor,pages=0,records=0,bytes=0,busy=false,closed=false,caughtUp=false;
  const seenCursors=new Set<string|null>([next]);
  const seenRevisions=new Map<string,string>();
  const current=()=>{try{const now=clock();return !context.signal.aborted&&context.current()===true&&instant(now)&&now>=startedAt&&now<deadline;}catch{return false;}};
  const permitted=(t:string,m:string,r:string,s:string)=>{try{return context.sourceAllowed(t,m,r,s)===true;}catch{return false;}};
  const result=(outcome:MailboxObservation["outcome"],reason:string,threads:readonly PrivateMailboxThread[]=[],advance:MailboxObservation["cursorAdvance"]=null):MailboxObservation=>
    ({outcome,reason,scope:copyScope(scope),pages,records,bytes,threads,cursorAdvance:advance,coverage:outcome==="complete"?"pageOnly":"notEstablished"});
  return {async readPage(){
    if(!authorized)return result("denied","scopeDenied");
    if(!current())return result("denied","noLongerCurrent");
    if(busy)return result("denied","busy");
    if(closed||caughtUp)return result("denied",caughtUp?"caughtUp":"priorReadIncomplete");
    if(pages>=limits.pages||records>=limits.records||bytes>=limits.bytes)return result("denied","budgetExhausted");
    const remainingBytes=limits.bytes-bytes,remainingRecords=limits.records-records;
    const readDeadline=Math.min(deadline,clock()+limits.readMs);
    if(readDeadline<=clock())return result("denied","noLongerCurrent");
    const controller=new AbortController();
    let rejectAbort:()=>void=()=>{};
    const aborted=new Promise<never>((_,reject)=>{rejectAbort=()=>reject(new Error("readCancelled"));});
    const stop=()=>{closed=true;controller.abort();rejectAbort();};
    const timer=setTimeout(stop,Math.max(1,readDeadline-clock()));
    context.signal.addEventListener("abort",stop,{once:true});
    busy=true;
    try {
      if(!current())return result("denied","noLongerCurrent");
      pages++;
      const raw=await Promise.race([read(Object.freeze({accountRef:scope.accountRef,folderRef:scope.folderRef,cursor:next}),
        {maxBytes:remainingBytes,maxRecords:remainingRecords,maxEvidenceBytes:limits.evidenceBytes,use:auth.custody.use,
          deadlineAt:readDeadline,signal:controller.signal}),aborted]);
      if(!(raw instanceof Uint8Array)){closed=true;return result("failure","invalidResponse");}
      bytes+=Math.min(raw.byteLength,remainingBytes);
      if(raw.byteLength>remainingBytes){closed=true;return result("failure","byteBudgetExceeded");}
      if(!current()||clock()>=readDeadline||controller.signal.aborted){closed=true;return result("denied","noLongerCurrent");}
      const row=record(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw)));
      if(!row||row.accountRef!==scope.accountRef||row.folderRef!==scope.folderRef||row.cursor!==next){
        closed=true;return result("denied","responseScopeMismatch");
      }
      if(!onlyKeys(row,["accountRef","folderRef","cursor","complete","caughtUp","nextCursor","threads"])||typeof row.complete!=="boolean"||typeof row.caughtUp!=="boolean"||!cursor(row.nextCursor)||row.nextCursor===null
        ||!Array.isArray(row.threads)||row.threads.length>remainingRecords){
        closed=true;return result("failure","invalidPage");
      }
      // Never publish a truncated or inconsistent page as cursor progress.
      if(!row.complete){closed=true;return result("partial","pageIncomplete");}
      if(seenCursors.has(row.nextCursor)&&!(row.caughtUp&&row.nextCursor===next&&row.threads.length===0)){
        closed=true;return result("partial","cursorDidNotAdvance");
      }
      const observedAt=clock(), threads:PrivateMailboxThread[]=[], threadIds=new Set<string>(), pageRevisions=new Map<string,string>();
      let count=0;
      for(const item of row.threads){
        const t=record(item);
        if(!t||!onlyKeys(t,["threadRef","revision","messages"])||!ref(t.threadRef)||!ref(t.revision)||threadIds.has(t.threadRef)||!Array.isArray(t.messages)||t.messages.length===0){
          closed=true;return result("failure","invalidThread");
        }
        count+=1+t.messages.length;
        if(count>remainingRecords){records=limits.records;closed=true;return result("failure","recordBudgetExceeded");}
        threadIds.add(t.threadRef);
        const messages:MailboxMessage[]=[], messageIds=new Set<string>();
        let previous=-1;
        for(const item of t.messages){
          const m=record(item);
          if(!m||!onlyKeys(m,["messageRef","revision","sequence","receivedAt","sourceRef","evidence"])||!ref(m.messageRef)||!ref(m.revision)||!ref(m.sourceRef)||messageIds.has(m.messageRef)
            ||typeof m.sequence!=="number"||!Number.isSafeInteger(m.sequence)||m.sequence<=previous
            ||!instant(m.receivedAt)||m.receivedAt>observedAt
            ||(auth.custody.use==="referencesOnly"?m.evidence!==null:
              m.evidence!==null&&(typeof m.evidence!=="string"||Buffer.byteLength(m.evidence)>limits.evidenceBytes))){
            closed=true;return result("failure","invalidMessage");
          }
          if(!permitted(t.threadRef,m.messageRef,m.revision,m.sourceRef)){closed=true;return result("denied","sourceDenied");}
          messageIds.add(m.messageRef);previous=m.sequence;
          messages.push({messageRef:m.messageRef,revision:m.revision,sequence:m.sequence,receivedAt:m.receivedAt,sourceRef:m.sourceRef,evidence:m.evidence as string|null});
        }
        const key=JSON.stringify([t.threadRef,t.revision]);
        // A repeated revision is not another finding. Keep page cursor progress but
        // suppress duplicate publication; no repeated content is interpreted here.
        const digest=createHash("sha256").update(JSON.stringify(messages)).digest("hex");
        const previousDigest=seenRevisions.get(key);
        if(previousDigest!==undefined&&previousDigest!==digest){closed=true;return result("partial","revisionContentConflict");}
        if(previousDigest===undefined){
          threads.push({threadRef:t.threadRef,revision:t.revision,messages,scope:copyScope(scope),observedAt,cursor:row.nextCursor,custody:{...auth.custody}});
          pageRevisions.set(key,digest);
        }
      }
      records+=count;
      if(!current()||clock()>=readDeadline){closed=true;return result("denied","noLongerCurrent");}
      for(const [key,digest] of pageRevisions)seenRevisions.set(key,digest);
      const advance={from:next,to:row.nextCursor,caughtUp:row.caughtUp};
      next=row.nextCursor;seenCursors.add(next);caughtUp=row.caughtUp;
      return result("complete","pageReadComplete",threads,advance);
    } catch {closed=true;return result(current()?"failure":"denied",current()?"providerReadFailed":"noLongerCurrent");}
    finally{clearTimeout(timer);context.signal.removeEventListener("abort",stop);controller.abort();busy=false;}
  }};
}

/** These are explicitly interpreted/verified facts from the trusted source owner,
 * never provider/model authorization, raw text heuristics or subject-line inference. */
export type VerifiedMailboxFact = {
  messageRef:string;revision:string;sourceRef:string;
  kind:"directRequest"|"promotional"|"resolution"|"other";
  deadlineAt:number|null;
  resolves:{messageRef:string;revision:string}|null;
};
export type ThreadReviewContext = {
  scope:MailboxScope;cursor:string|null;threadRevision:string;
  now:number;sourceValidUntil:number;current:boolean;factsComplete:boolean;
};
export type ThreadReceipt = {scope:MailboxScope;threadRef:string;revision:string;cursor:string|null;
  requestRefs:readonly {messageRef:string;revision:string}[]};
export type ThreadReview = {
  disposition:"hold"|"discard"|"consider"|"duplicate";reason:string;authority:false;
  requests:readonly {messageRef:string;revision:string;sourceRef:string;deadlineAt:number|null}[];
};
/** Pure, owner-local evaluation. A complete fact view must account for every current
 * message, including later replies. A deadline is only the supplied verified date;
 * no text is inspected, no claim of an obligation or permission to contact is made. */
export function reviewPrivateMailboxThread(thread:PrivateMailboxThread,facts:readonly VerifiedMailboxFact[],context:ThreadReviewContext,prior:readonly ThreadReceipt[]):ThreadReview {
  const out=(disposition:ThreadReview["disposition"],reason:string,requests:ThreadReview["requests"]=[]):ThreadReview=>({disposition,reason,authority:false,requests});
  if(context.current!==true||!scopeFields.every(k=>ref(thread.scope[k]))||!ref(thread.threadRef)||!ref(thread.revision)||!cursor(thread.cursor)||!sameMailboxScope(thread.scope,context.scope)||thread.cursor!==context.cursor||thread.revision!==context.threadRevision)
    return out("hold","scopeOrRevisionNotCurrent");
  if(!instant(context.now)||!instant(context.sourceValidUntil)||!instant(thread.observedAt)||thread.observedAt>context.now||context.now>=context.sourceValidUntil)
    return out("hold","sourceNotCurrent");
  if(context.factsComplete!==true||thread.messages.length===0||thread.messages.length>128||facts.length!==thread.messages.length||prior.length>128
    ||prior.some(r=>r.requestRefs.length>128)||prior.reduce((n,r)=>n+r.requestRefs.length,0)>256)return out("hold","factViewIncomplete");
  const previous=prior.filter(r=>sameMailboxThread(thread,r));
  if(previous.some(r=>r.revision===thread.revision))return out("duplicate","threadRevisionReviewed");
  const byMessage=new Map<string,VerifiedMailboxFact>();
  for(const f of facts){
    if(byMessage.has(f.messageRef)||!ref(f.messageRef)||!ref(f.revision)||!ref(f.sourceRef)
      ||!["directRequest","promotional","resolution","other"].includes(f.kind)
      ||(f.deadlineAt!==null&&(!instant(f.deadlineAt)||f.kind!=="directRequest"))
      ||(f.kind==="resolution"?(!f.resolves||!ref(f.resolves.messageRef)||!ref(f.resolves.revision)):f.resolves!==null))return out("hold","factViewIncomplete");
    byMessage.set(f.messageRef,f);
  }
  const pending=new Map<string,ThreadReview["requests"][number]>();
  const knownRequests=new Map<string,string>(), observedMessages=new Set<string>();
  let previousSequence=-1;
  for(const message of thread.messages){
    const fact=byMessage.get(message.messageRef);
    if(observedMessages.has(message.messageRef)||!fact||fact.revision!==message.revision||fact.sourceRef!==message.sourceRef||!Number.isSafeInteger(message.sequence)||message.sequence<=previousSequence||!instant(message.receivedAt)||message.receivedAt>thread.observedAt)
      return out("hold","factRevisionMismatch");
    previousSequence=message.sequence;observedMessages.add(message.messageRef);
    if(fact.kind==="directRequest"){
      knownRequests.set(fact.messageRef,fact.revision);
      pending.set(fact.messageRef,{messageRef:fact.messageRef,revision:fact.revision,sourceRef:fact.sourceRef,deadlineAt:fact.deadlineAt});
    }else if(fact.kind==="resolution"){
      const target=fact.resolves!;
      if(knownRequests.get(target.messageRef)!==target.revision)return out("hold","resolutionUnconfirmed");
      pending.delete(target.messageRef);
    }
  }
  if(pending.size===0)return out("discard",knownRequests.size?"explicitlyResolved":"noVerifiedDirectRequest");
  const reviewed=new Set(previous.flatMap(receipt=>receipt.requestRefs.map(p=>JSON.stringify([p.messageRef,p.revision]))));
  const fresh=[...pending.values()].filter(r=>!reviewed.has(JSON.stringify([r.messageRef,r.revision])));
  if(!fresh.length)return out("duplicate","requestAlreadyReviewed");
  if(fresh.some(r=>r.deadlineAt!==null&&r.deadlineAt<=context.now))return out("hold","deadlineNeedsFreshReview");
  return out("consider","verifiedDirectRequest",fresh);
}
