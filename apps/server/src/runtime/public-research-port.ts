import {createHash} from "node:crypto";
import type {ResearchGrant, ResearchRights} from "./research-acquisition.ts";

/** Owner-configured public catalog only. The port accepts references, never prompt text.
 * The trusted host must establish that each label is benign, public and non-personal.
 * No inference from a label or a matching catalog entry establishes authority. */
export type PublicSubject = {ref:string; terms:string; domain:"events"|"culture"|"generalInterest"};
export type PublicArea = {ref:string; label:string}; // explicitly selected coarse area, never coordinates/address
export type PublicResearchAdmission = {
  scopeKey:string; policyRevision:string; subjectRef:string; areaRef:string|null; deadlineAt:number;
};
export type PublicResearchGrant = ResearchGrant & {
  approvedAreas:readonly string[];
};
export type PublicSource = {sourceId:string; canonicalUrl:string; origin:string};
export type PublicSourcePolicy = (source:PublicSource, rights:ResearchRights)=>boolean;
export type PublicResearchContext = {
  signal:AbortSignal;
  /** Trusted host binds this predicate to the exact authenticated scope, grant,
   * policy revision, source rights, and the existing reserved Discovery job. */
  current:()=>boolean;
  sourceAllowed:PublicSourcePolicy;
  now?:()=>number;
};
export type PublicReadLimits = {maxBytes:number; maxEvidenceBytes:number; use:ResearchRights["use"]; deadlineAt:number; signal:AbortSignal};
export type PublicQuery = {terms:string; area:string|null};
/** Trusted composition only: adapters enforce byte/deadline/cancellation bounds at
 * their own transport boundary, including streaming and redirects. Only the configured
 * public endpoint and approved public origins may be used; tokens are data, not URLs.
 * A references-only adapter must omit snippets and return null evidence. No credentials,
 * network transport, raw URL fetch or autonomous sequencing is provided here.
 * Search and retrieve return bounded UTF-8 JSON per the wire types below. */
export interface PublicResearchProvider {
  readonly origin:string;
  search(query:PublicQuery, limits:PublicReadLimits):Promise<Uint8Array>;
  retrieve(reference:{origin:string; token:string}, limits:PublicReadLimits):Promise<Uint8Array>;
}
export type PublicSearchWire = {complete:boolean; results:readonly (PublicSource & {token:string; title:string; snippet?:string})[]};
export type PublicRetrievalWire = PublicSource & {
  complete:boolean; revision:string; updatedAt:number; title:string; evidence:string|null; conflicting:boolean;
};
/** Reference identity is issued by this job only and cannot be reconstructed from
 * strings, a client request, a model claim, or a different job. */
export type PublicResultRef = Readonly<{sourceId:string; canonicalUrl:string}>;
export type PublicSearchHit = {ref:PublicResultRef; source:PublicSource; title:string; snippet:string|null; observedAt:number; verification:"snippetOnly"; rights:ResearchRights};
export type PublicEvidence = {source:PublicSource; revision:string; updatedAt:number; retrievedAt:number; title:string; excerpt:string|null; digest:string|null; rights:ResearchRights; verification:"sourceRetrieved"|"conflicting"};
export type PublicResearchResult<T> = {
  outcome:"complete"|"partial"|"denied"|"failure"; reason:string; reads:number; bytes:number;
  coverage:"notEstablished"; providerOrigin:string; policyRevision:string; value:T|null;
};
export interface PublicResearchJob {
  search():Promise<PublicResearchResult<PublicSearchHit[]>>;
  retrieve(ref:PublicResultRef):Promise<PublicResearchResult<PublicEvidence>>;
}
const bounded=(v:number|undefined,max:number)=>v===undefined?max:Number.isSafeInteger(v)&&v>0?Math.min(v,max):0;
const refSafe=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/u.test(v);
const labelSafe=(v:unknown):v is string=>typeof v==="string"&&v.length<=96&&v===v.normalize("NFC")&&v===v.trim()&&/^[\p{L}][\p{L}\p{M} .,'â€™&()-]*$/u.test(v);
const textSafe=(v:unknown,max:number):v is string=>typeof v==="string"&&v.length>0&&Buffer.byteLength(v)<=max;
const instant=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&Math.abs(v)<=8.64e15;
const record=(v:unknown):Record<string,unknown>|null=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
function publicUrl(v:unknown):URL|null {
  if(typeof v!=="string"||v.length>2048)return null;
  try {const url=new URL(v);return url.protocol==="https:"&&!url.username&&!url.password&&!url.hash&&url.href===v?url:null;}catch{return null;}
}
function validOrigin(v:unknown):v is string {
  if(typeof v!=="string")return false;
  const url=publicUrl(v+"/");return !!url&&url.origin===v;
}
function sourceOf(row:Record<string,unknown>):PublicSource|null {
  const url=publicUrl(row.canonicalUrl);
  return url&&row.origin===url.origin&&refSafe(row.sourceId)?{sourceId:row.sourceId,canonicalUrl:url.href,origin:url.origin}:null;
}
function validRights(r:ResearchRights):boolean {
  return refSafe(r.policyRef)&&!!publicUrl(r.licenseUrl)&&["passages","referencesOnly"].includes(r.use)
    &&["none","references","passages"].includes(r.retain)&&!(r.use==="referencesOnly"&&r.retain==="passages");
}
type Issued={source:PublicSource;token:string};

/** One explicitly admitted job. No scheduler, persistent records, provider selection,
 * retries or further search/retrieval without an explicit caller operation.
 * This conservative port preserves approvedTopics; an open-ended authority adapter
 * must first supply a separately approved public-subject/area catalog projection.
 * Source exclusions and current rights remain with the trusted host source policy. */
export function createPublicResearchJob(
  request:PublicResearchAdmission, grant:PublicResearchGrant, catalog:readonly PublicSubject[], areas:readonly PublicArea[],
  provider:PublicResearchProvider, context:PublicResearchContext
):PublicResearchJob {
  const admission=structuredClone(request), authority=structuredClone(grant);
  const clock=context.now??Date.now;
  const startedAt=clock();
  const limits={reads:bounded(authority.bounds?.reads,4),bytes:bounded(authority.bounds?.bytes,512*1024),
    readMs:bounded(authority.bounds?.readMs,4000),totalMs:bounded(authority.bounds?.totalMs,8000),
    passageBytes:bounded(authority.bounds?.passageBytes,24*1024)};
  const deadline=Math.min(admission.deadlineAt,startedAt+limits.totalMs);
  const providerOrigin=provider.origin;
  const search=provider.search.bind(provider), retrieve=provider.retrieve.bind(provider);
  // Catalog lookup does not serialize any owner/private identifiers into the public request.
  const subject=catalog.length<=256?catalog.find(s=>s.ref===admission.subjectRef):undefined;
  const area=admission.areaRef===null?null:areas.length<=128?areas.find(a=>a.ref===admission.areaRef):undefined;
  const query:PublicQuery|null=subject&&labelSafe(subject.terms)&&["events","culture","generalInterest"].includes(subject.domain)
    &&(area===null||(area&&labelSafe(area.label)))?Object.freeze({terms:subject.terms,area:area===null?null:area.label}):null;
  const authorized=Object.keys(admission).every(k=>["scopeKey","policyRevision","subjectRef","areaRef","deadlineAt"].includes(k))
    &&refSafe(admission.scopeKey)&&refSafe(admission.policyRevision)&&refSafe(admission.subjectRef)
    &&admission.scopeKey===authority.scopeKey&&admission.policyRevision===authority.policyRevision
    &&authority.mode==="approvedTopics"&&authority.approvedTopics.length<=256&&authority.approvedTopics.includes(admission.subjectRef)
    &&authority.approvedAreas.length<=128&&(admission.areaRef===null||(refSafe(admission.areaRef)&&authority.approvedAreas.includes(admission.areaRef)))
    &&authority.allowedOrigins.length<=128&&authority.allowedOrigins.every(validOrigin)&&validOrigin(providerOrigin)
    &&authority.allowedOrigins.includes(providerOrigin)&&validRights(authority.rights)&&query!==null
    &&catalog.filter(s=>s.ref===admission.subjectRef).length===1
    &&(admission.areaRef===null||areas.filter(a=>a.ref===admission.areaRef).length===1)
    &&instant(startedAt)&&instant(admission.deadlineAt)&&Object.values(limits).every(n=>n>0);
  const issued=new Map<PublicResultRef,Issued>();
  let reads=0, bytes=0, busy=false, closed=false;
  const result=<T>(outcome:PublicResearchResult<T>["outcome"],reason:string,value:T|null=null):PublicResearchResult<T>=>
    ({outcome,reason,reads,bytes,coverage:"notEstablished",providerOrigin,policyRevision:authority.policyRevision,value});
  const current=()=>{try{return !context.signal.aborted&&context.current()===true&&instant(clock())&&clock()>=startedAt&&clock()<deadline;}catch{return false;}};
  const permitted=(source:PublicSource)=>{try{return authority.allowedOrigins.includes(source.origin)&&context.sourceAllowed(Object.freeze({...source}),Object.freeze({...authority.rights}))===true;}catch{return false;}};
  const rights=()=>({...authority.rights});
  const deny=()=>!authorized?"scopeDenied":!current()?"noLongerCurrent":closed?"priorReadUnresolved":reads>=limits.reads||bytes>=limits.bytes?"budgetExhausted":busy?"busy":null;

  async function invoke<T>(call:(b:PublicReadLimits)=>Promise<Uint8Array>, decode:(row:Record<string,unknown>)=>PublicResearchResult<T>):Promise<PublicResearchResult<T>> {
    const reason=deny();if(reason)return result("denied",reason);
    const remaining=limits.bytes-bytes;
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
      reads++;
      // The trusted adapter must honor the abort and size contract; late completions
      // are detached and cannot publish. Every attempted call is charged.
      const raw=await Promise.race([call({maxBytes:remaining,maxEvidenceBytes:limits.passageBytes,use:authority.rights.use,deadlineAt:readDeadline,signal:controller.signal}),aborted]);
      if(!(raw instanceof Uint8Array))return result("failure","invalidResponse");
      bytes+=Math.min(raw.byteLength,remaining);
      if(raw.byteLength>remaining)return result("failure","byteBudgetExceeded");
      if(!current()||clock()>=readDeadline||controller.signal.aborted)return result("denied","noLongerCurrent");
      const row=record(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw)));
      if(!row)return result("failure","invalidResponse");
      const decoded=decode(row);
      if(!current()||clock()>=readDeadline)return result("denied","noLongerCurrent");
      return decoded;
    } catch {return result(current()?"failure":"denied",current()?"providerReadFailed":"noLongerCurrent");}
    finally {clearTimeout(timer);context.signal.removeEventListener("abort",stop);controller.abort();busy=false;}
  }
  return {
    async search(){
      if(!query)return result("denied","scopeDenied");
      return invoke(b=>search(query,b),row=>{
        if(typeof row.complete!=="boolean"||!Array.isArray(row.results)||row.results.length>20)return result("failure","invalidSearchResponse");
        const hits:PublicSearchHit[]=[];
        const pending:{ref:PublicResultRef;issued:Issued}[]=[];
        for(const item of row.results){
          const v=record(item);if(!v)continue;
          const source=sourceOf(v);
          if(!source||!permitted(source)||!refSafe(v.token)||!textSafe(v.title,256)
            ||(v.snippet!==undefined&&(!textSafe(v.snippet,1024)||authority.rights.use==="referencesOnly")))continue;
          const ref=Object.freeze({sourceId:source.sourceId,canonicalUrl:source.canonicalUrl});
          pending.push({ref,issued:{source:{...source},token:v.token}});
          hits.push({ref,source:{...source},title:v.title,snippet:authority.rights.use==="passages"&&typeof v.snippet==="string"?v.snippet:null,
            observedAt:clock(),verification:"snippetOnly",rights:rights()});
        }
        if(!current())return result("denied","noLongerCurrent");
        for(const entry of pending)issued.set(entry.ref,entry.issued);
        return result("partial",row.complete&&hits.length===row.results.length?"searchReferencesOnly":"incompleteSearch",hits);
      });
    },
    async retrieve(ref){
      const reason=deny();if(reason)return result("denied",reason);
      const selected=issued.get(ref);
      if(!selected||!permitted(selected.source))return result("denied","sourceDenied");
      return invoke(b=>retrieve(Object.freeze({origin:selected.source.origin,token:selected.token}),b),row=>{
        const source=sourceOf(row);
        if(!source||source.sourceId!==selected.source.sourceId||source.canonicalUrl!==selected.source.canonicalUrl
          ||source.origin!==selected.source.origin||!permitted(source))return result("partial","sourceIdentityUnconfirmed");
        if(typeof row.complete!=="boolean"||typeof row.conflicting!=="boolean"||!refSafe(row.revision)
          ||!instant(row.updatedAt)||row.updatedAt>clock()||!textSafe(row.title,256)
          ||(authority.rights.use==="passages"?!textSafe(row.evidence,limits.passageBytes):row.evidence!==null))
          return result("partial","sourceMetadataIncomplete");
        const excerpt=typeof row.evidence==="string"&&authority.rights.use==="passages"?row.evidence:null;
        const evidence:PublicEvidence={source,revision:row.revision,updatedAt:row.updatedAt,retrievedAt:clock(),title:row.title,
          excerpt,digest:excerpt===null?null:createHash("sha256").update(excerpt).digest("hex"),rights:rights(),
          verification:row.conflicting?"conflicting":"sourceRetrieved"};
        // Complete describes only this bounded read, not truth or topic coverage.
        return result(row.complete&&!row.conflicting?"complete":"partial",row.conflicting?"conflictingSourceEvidence":row.complete?"sourceReadComplete":"incompleteSourceRead",evidence);
      });
    }
  };
}
