import {createHash} from 'node:crypto';

/** Trusted host composition only. No environment/turn-selected adapter. An
 * offline adapter must account for the entire group and supplied context,
 * reject overlength (512 tokens including specials), and never truncate.
 * supportedComplete means the exact statement is supported by the complete
 * selected quote, preserves its substantive propositions, and is unambiguous
 * and not contradicted in the supplied context. Other passages cannot supply
 * missing facts. Optional antecedentStart identifies an exact adjacent prefix
 * in the same source, ending at start: it can resolve an unambiguous target
 * reference only. A non-temporal prefix is separately admitted exact complete
 * source sentence(s), not necessarily separately rendered; check the target
 * and required witness together. Temporal accepted-order rules remain.
 * The 512-token inference envelope includes complete target, required prefix,
 * statement and specials; account for all supplied conflict context without
 * truncation (otherwise abstain). This is empirical, not deterministic proof.
 * Qualification of the exact runtime and decision policy is external to this port. */
export type SemanticProfile=Readonly<{artifactSha256:string;runtimeSha256:string;decisionSha256:string;profileSha256:string}>;
export type SemanticPair=Readonly<{statement:string;quote:string;sourceRevision:string;locator:string;sourceLocator:string;start:number;end:number;antecedentStart?:number;sourceDigest:string;eventDate?:string}>;
export type SemanticEvidence=Readonly<{title:string;edition:string;locator:string;sourceRevision:string;digest:string;text:string}>;
export type SemanticRequest=Readonly<{profile:SemanticProfile;requestDigest:string;pairs:readonly SemanticPair[];context:readonly SemanticEvidence[];maxSequenceTokens:512}>;
export type SemanticResult=Readonly<{profile:SemanticProfile;requestDigest:string;decisions:readonly ('supportedComplete'|'unsupported'|'uncertain'|'overlength')[]}>;
export type IndependentSemanticVerifier=Readonly<{profile:SemanticProfile;current:()=>boolean;verify:(request:SemanticRequest,signal:AbortSignal)=>Promise<SemanticResult>}>;
const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function semanticProfileIdentity(profile:SemanticProfile|undefined):string|undefined {
 if(!profile||Object.keys(profile).sort().join(',')!=='artifactSha256,decisionSha256,profileSha256,runtimeSha256')return;
 const values=[profile.artifactSha256,profile.runtimeSha256,profile.decisionSha256,profile.profileSha256];
 if(values.some(v=>typeof v!=='string'||!/^[a-f0-9]{64}$/u.test(v)))return;
 return digest(values);
}
export function bindSemanticVerifier(adapter:IndependentSemanticVerifier|undefined):IndependentSemanticVerifier|undefined {
 if(!adapter)return;
 const identity=semanticProfileIdentity(adapter.profile);if(!identity||typeof adapter.current!=='function'||typeof adapter.verify!=='function')return;
 const profile=Object.freeze({...adapter.profile}),verify=adapter.verify.bind(adapter),current=adapter.current.bind(adapter);
 return Object.freeze({profile,current:()=>{try{return semanticProfileIdentity(adapter.profile)===identity&&current()===true;}catch{return false;}},verify});
}
/** A late, partial, mismatched or malformed decision never authorizes text. */
export async function verifySemanticBatch(adapter:IndependentSemanticVerifier,pairs:readonly SemanticPair[],context:readonly SemanticEvidence[],signal:AbortSignal,deadline:number,current:()=>boolean):Promise<readonly boolean[]|undefined> {
 const bound=Math.min(deadline,Date.now()+1000);
 // A locator in a particular source revision must identify one immutable
 // body and edition. An ambiguous packet cannot support a paraphrase.
 if(!Array.isArray(context)||!Array.isArray(pairs)||context.length>8||pairs.length>3||
    !semanticProfileIdentity(adapter.profile))return;
 const bodies=new Map<string,string>();
 for(const evidence of context){
   if(!evidence || typeof evidence.text!=='string'||!evidence.sourceRevision||!evidence.locator||
      !evidence.edition||!evidence.title||!evidence.digest)return;
   const key=JSON.stringify([evidence.sourceRevision,evidence.locator]);
   const identity=JSON.stringify([evidence.digest,evidence.edition,evidence.title]);
   if(bodies.has(key)&&bodies.get(key)!==identity)return;
   bodies.set(key,identity);
 }
 for(const pair of pairs)if(!pair||typeof pair.statement!=='string'||!pair.statement.trim()||
   typeof pair.quote!=='string'||!pair.quote.trim())return;
 if(!pairs.length||pairs.length>3||pairs.some(p=>Buffer.byteLength(p.statement)>900||Buffer.byteLength(p.quote)>900||!Number.isSafeInteger(p.start)||!Number.isSafeInteger(p.end)||p.start<0||p.end<=p.start||!context.some(e=>e.sourceRevision===p.sourceRevision&&e.locator===p.sourceLocator&&e.digest===p.sourceDigest&&p.end<=e.text.length&&e.text.slice(p.start,p.end)===p.quote&&(p.antecedentStart===undefined||Number.isSafeInteger(p.antecedentStart)&&p.antecedentStart>=0&&p.antecedentStart<p.start&&Buffer.byteLength(e.text.slice(p.antecedentStart,p.end))<=900&&!/[\r\n]/u.test(e.text.slice(p.antecedentStart,p.start)))))||context.length>8||context.some(e=>createHash('sha256').update(e.text).digest('hex')!==e.digest)||Buffer.byteLength(JSON.stringify(context))>40000||!Number.isFinite(bound)||bound<=Date.now()||signal.aborted||!current()||!adapter.current())return undefined;
 const controller=new AbortController(),combined=AbortSignal.any([signal,controller.signal]);
 const timer=setTimeout(()=>controller.abort(),Math.max(1,bound-Date.now()));
 const fence=setInterval(()=>{try{if(!current()||!adapter.current())controller.abort();}catch{controller.abort();}},25);
 let remove=()=>{};
 try{
  const body={profile:adapter.profile,pairs:Object.freeze(pairs.map(p=>Object.freeze({...p}))),context:Object.freeze(context.map(p=>Object.freeze({...p}))),maxSequenceTokens:512 as const};
  const request=Object.freeze({...body,requestDigest:digest(body)});
  const cancelled=new Promise<undefined>(resolve=>{const abort=()=>resolve(undefined);combined.addEventListener('abort',abort,{once:true});remove=()=>combined.removeEventListener('abort',abort);if(combined.aborted)abort();});
  const result=await Promise.race([adapter.verify(request,combined),cancelled]);
  if(combined.aborted||Date.now()>=bound||!current()||!adapter.current()||!result||Object.keys(result).sort().join(',')!=='decisions,profile,requestDigest'||semanticProfileIdentity(result.profile)!==semanticProfileIdentity(adapter.profile)||result.requestDigest!==request.requestDigest||!Array.isArray(result.decisions)||result.decisions.length!==pairs.length||Array.from(result.decisions).some(v=>!['supportedComplete','unsupported','uncertain','overlength'].includes(v)))return undefined;
  return result.decisions.map(v=>v==='supportedComplete');
 }catch{return undefined;}finally{clearTimeout(timer);clearInterval(fence);remove();controller.abort();}
}
