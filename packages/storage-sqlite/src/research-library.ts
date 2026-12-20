import {createHash,createHmac} from 'node:crypto';
import type {Database,Transaction} from './database.ts';
import type {UnderstandingScope,UnderstandingRecord} from './understanding.ts';
import {createContractValidator} from '@lifestream/contracts';

export type ResearchContext = {
 scope: UnderstandingScope; policyRevision: string; recoveryEpoch: string;
 allowRead: boolean; allowSave: boolean; fixedEdition: boolean;
 /** Host-internal policy version for independently checked derived renderings. */
 requireSourceLineage?: boolean;
 /** Explicit trusted spoiler admission; absent callback allows only none. */
 allowSpoiler?: (spoilerClass:string)=>boolean;
 /** Host obtains this from current authenticated relationship/control and recovery authority. */
 current: () => boolean;
};
export type ResearchExclusion={kind:'topic'|'source'|'claim';id:string;identityDigests?:readonly string[]};
export type ResearchToken = {scopeKey:string; topicId:string; revision:number; epoch:number; relationshipEpoch:number; policyRevision:string; recoveryEpoch:string; issuedAt:number; serveUntil?:number};
export type ResearchTopic = {topicId:string; title:string; aliases:string[]; edition:string; language:string; purpose:string; boundary:string};
export type ResearchSource = {sourceId:string; revisionId:string; family:string; publisher:string; title:string; url:string; canonicalUrl?:string; locator:string; edition:string; language:string; sourceType:string; publishedAt:number|null; updatedAt:number|null; retrievedAt:number; checkedAt:number; digest:string; extractor:string; rightsPolicy:string; rightsUntil:number|null; rights:'derived'|'metadata'; etag?:string; lastModified?:string};
export type ResearchSourceLineage = Readonly<{version:1;digests:readonly string[]}>;
export type ResearchClaim = {sourceLineage?:ResearchSourceLineage;claimId:string; revisionId:string; statement:string; subject:string; predicate:string; value:string; unit?:string; edition:string; effectiveFrom:number|null; effectiveUntil:number|null; asOf:number; checkedAt:number; uncertainty:string; spoilerClass:string; epistemicClass:string; verificationMode:'on_change'|'time_bounded'; nextCheckAt:number|null; usableUntil:number|null; purgeAfter:number|null; supersedes?:string};
export type ResearchEvidence = {claimRevision:string; sourceRevision:string; locator:string; stance:'support'|'challenge'; disposition:'paraphrased'|'quoted'; entailment:string};
export type ResearchCheck = {checkId:string; from:number; through:number; checkedThrough:number|null; attempted:string[]; completeSources:string[]; status:'complete'|'partial'|'denied'; completedAt:number; reason:string};
export type ResearchBatch = {topic:ResearchTopic; sources:ResearchSource[]; claims:ResearchClaim[]; evidence:ResearchEvidence[]; check:ResearchCheck};
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const uuid=(v:unknown)=>{const h=digest(v);return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-8'+h.slice(17,20)+'-'+h.slice(20,32);};
const validator=createContractValidator();
const keyOf=(s:UnderstandingScope)=>digest([s.assistantId,s.userId,s.relationshipId,s.deploymentId]);
const norm=(v:string)=>v.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
const keyed=(k:string,kind:string,value:unknown)=>createHmac('sha256',k).update(JSON.stringify([kind,value])).digest('hex');
const sentenceSegmenter=new Intl.Segmenter('en',{granularity:'sentence'});
/** Keep the existing whole-statement digest namespace. Contiguous groups also
 * carry each complete sentence in that namespace, so exact erased constituents
 * cannot reappear under a different grouping. Never persist plaintext tokens. */
const statementKeys=(k:string,edition:string,statement:string):[string,...string[]]=>{
 if(typeof statement!=='string'||!statement.length||Buffer.byteLength(statement)>1024)throw Error('research_unavailable_or_changed');
 const whole=keyed(k,'claim-statement',[norm(edition),norm(statement)]),keys=new Set([whole]);
 for(const part of sentenceSegmenter.segment(statement)){const text=part.segment.trim();if(/[.!?]["'’”)\]]*$/u.test(text))keys.add(keyed(k,'claim-statement',[norm(edition),norm(text)]));}
 return [whole,...[...keys].filter(d=>d!==whole)];
};
const validLineage=(v:unknown):v is ResearchSourceLineage=>!!v&&typeof v==='object'&&Object.keys(v).sort().join(',')==='digests,version'&&(v as ResearchSourceLineage).version===1&&Array.isArray((v as ResearchSourceLineage).digests)&&(v as ResearchSourceLineage).digests.length>0&&(v as ResearchSourceLineage).digests.length<=64&&new Set((v as ResearchSourceLineage).digests).size===(v as ResearchSourceLineage).digests.length&&(v as ResearchSourceLineage).digests.every(d=>typeof d==='string'&&/^[a-f0-9]{64}$/u.test(d));
const claimKeys=(k:string,c:Pick<ResearchClaim,'subject'|'predicate'|'value'|'unit'|'edition'|'effectiveFrom'|'effectiveUntil'|'statement'|'sourceLineage'>)=>[keyed(k,'claim-identity',[norm(c.subject),norm(c.predicate),norm(c.value),norm(c.unit??''),norm(c.edition),c.effectiveFrom,c.effectiveUntil]),...statementKeys(k,c.edition,c.statement),...(c.sourceLineage===undefined?[]:validLineage(c.sourceLineage)?c.sourceLineage.digests:fail())] as const;
const sourceKeys=(k:string,s:Pick<ResearchSource,'url'|'canonicalUrl'|'edition'|'language'|'family'|'digest'>)=>[keyed(k,'source-representation',[new URL(s.canonicalUrl??s.url).href,norm(s.edition),norm(s.language)]),keyed(k,'source-bytes',s.digest),keyed(k,'source-family-digest',[norm(s.family),s.digest])] as const;
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const nullable=(v:unknown)=>v===null||finite(v);
const bounded=(v:unknown,max=1024):v is string=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v)<=max;
const fields=(value:object,allowed:string)=>!!value&&Object.keys(value).every(k=>allowed.split(' ').includes(k));
const opaque=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
const validUrl=(v:string)=>{try{const url=new URL(v);return ['https:','http:'].includes(url.protocol)&&!url.username&&!url.password&&!url.search&&!url.hash;}catch{return false;}};
const fail=()=>{throw Error('research_unavailable_or_changed')};
const taggedIdentity=(id:string)=>/^derived-v1-[a-f0-9]{64}$/u.test(id);
const tagged=(id:string)=>typeof id==='string'&&id.startsWith('derived-v1-');
function validClaimLineage(cl:ResearchClaim,required=false):boolean {
 if(!required&&!tagged(cl.claimId)&&!tagged(cl.revisionId)&&cl.sourceLineage===undefined)return true;
 return taggedIdentity(cl.claimId)&&taggedIdentity(cl.revisionId)&&validLineage(cl.sourceLineage)&&cl.value===cl.statement;
}
const taggedExclusion=(target:ResearchExclusion)=>target.kind==='claim'&&tagged(target.id);
const unresolvedLineageKey=(k:string)=>keyed(k,'research-lineage-unresolved',1);
const lineageReceipt=(k:string,target:ResearchExclusion,keys:readonly string[])=>keyed(k,'research-source-lineage-exclusion-receipt/v1',[target.kind,target.id,keys]);
function validTaggedReceipt(k:string,target:ResearchExclusion):boolean {
 if(!taggedExclusion(target))return true;
 const keys=target.identityDigests;
 if(!taggedIdentity(target.id)||!keys||keys.length<4||keys.length>8192||keys.some(d=>typeof d!=='string'||!/^[a-f0-9]{64}$/u.test(d))||new Set(keys).size!==keys.length)return false;
 const nonreceipt=keys.slice(0,-1);
 return nonreceipt.every((d,i)=>i===0||nonreceipt[i-1]!<d)&&keys.at(-1)===lineageReceipt(k,target,nonreceipt);
}
const limits={topics:128,sources:1024,claims:2048,checks:1024,bytes:8*1024*1024};
const min=(...times:(number|null|undefined)[])=>Math.min(...times.filter((v):v is number=>typeof v==='number'),Number.MAX_SAFE_INTEGER);
type ScopeRow={epoch:number;clock_ms:number;recovery_epoch:string};
type TopicRow={revision:number;policy_revision:string;payload:string};
type ClaimRow={active:number;payload:string};
type ViewClaim=ResearchClaim & {sources:ResearchSource[]; evidence:ResearchEvidence[]; families:string[]; status:'current'|'historical'|'conflict'; serveUntil:number};
/** Discovery-owned durable research. All external admission and evidence checking remains in the authenticated host. */
export class ResearchLibrary {
 private observedMs=0;
 constructor(private db:Database,private now:()=>number=Date.now){}
 private clock(){const n=this.now();if(!finite(n)||n<this.observedMs)fail();this.observedMs=n;return n;}
 private allowed(c:ResearchContext,save=false){if(!c.current()||!(save?c.allowSave:c.allowRead)||!bounded(c.policyRevision,256)||!bounded(c.recoveryEpoch,256)||!Object.values(c.scope).every(v=>bounded(v,256)))fail();}
 private state(c:ResearchContext):ScopeRow|undefined{return this.db.readGet<ScopeRow>('SELECT epoch,clock_ms,recovery_epoch FROM research_scopes WHERE scope_key=?',keyOf(c.scope));}
 private relationship(c:ResearchContext){return this.db.readGet<{epoch:number;recovery_epoch:string|null}>('SELECT epoch,recovery_epoch FROM research_relationship_fences WHERE relationship_id=?',c.scope.relationshipId);}
 private topic(c:ResearchContext,id:string):TopicRow|undefined{return this.db.readGet<TopicRow>('SELECT revision,policy_revision,payload FROM research_topics WHERE scope_key=? AND topic_id=?',keyOf(c.scope),id);}
 snapshot(c:ResearchContext,topicId:string):ResearchToken {
  this.allowed(c);if(!opaque(topicId))fail();const row=this.state(c),topic=this.topic(c,topicId),relationship=this.relationship(c),now=this.clock();
  const k=keyOf(c.scope);if(row&&this.db.readGet('SELECT 1 FROM research_identity_denials WHERE scope_key=? AND identity_digest=?',k,unresolvedLineageKey(k)))fail();
  if(relationship?.recovery_epoch!=null&&relationship.recovery_epoch!==c.recoveryEpoch)fail();
  if(row&&(row.recovery_epoch!==c.recoveryEpoch||row.clock_ms>now)||topic&&topic.policy_revision!==c.policyRevision)fail();
  return {scopeKey:keyOf(c.scope),topicId,revision:topic?.revision??0,epoch:row?.epoch??0,relationshipEpoch:relationship?.epoch??0,policyRevision:c.policyRevision,recoveryEpoch:c.recoveryEpoch,issuedAt:now};
 }
 isCurrent(c:ResearchContext,token:ResearchToken):boolean {
  try{const fresh=this.snapshot(c,token.topicId);return fresh.scopeKey===token.scopeKey&&fresh.epoch===token.epoch&&fresh.relationshipEpoch===token.relationshipEpoch&&fresh.revision===token.revision&&fresh.policyRevision===token.policyRevision&&fresh.recoveryEpoch===token.recoveryEpoch&&this.now()>=token.issuedAt&&(token.serveUntil===undefined||this.now()<token.serveUntil);}catch{return false;}
 }
 private insertImmutable(tx:Transaction,table:string,where:string,ids:string[],payload:unknown,sql:string,args:unknown[]){
  const encoded=JSON.stringify(payload),prior=tx.get<{payload:string}>(`SELECT payload FROM ${table} WHERE ${where}`,...ids);
  if(prior){if(prior.payload!==encoded)fail();return;}
  tx.run(sql,...args,encoded);
 }
 commit(c:ResearchContext,token:ResearchToken,batch:ResearchBatch):ResearchToken {
  this.allowed(c,true);const k=keyOf(c.scope),id=token.topicId,now=this.clock(),{topic,sources,claims,evidence,check}=batch;
  if(!fields(batch,'topic sources claims evidence check')||!fields(topic,'topicId title aliases edition language purpose boundary')||!fields(check,'checkId from through checkedThrough attempted completeSources status completedAt reason')||topic.topicId!==id||!bounded(topic.title)||!bounded(topic.edition)||!bounded(topic.language,32)||!bounded(topic.purpose)||!bounded(topic.boundary)||!Array.isArray(topic.aliases)||topic.aliases.length>16||!topic.aliases.every(a=>bounded(a))||sources.length>8||claims.length>32||evidence.length>256||!opaque(check.checkId)||!finite(check.from)||!finite(check.through)||check.from>=check.through||check.completedAt>now||!finite(check.completedAt)||!nullable(check.checkedThrough)||check.attempted.length>8||check.completeSources.length>8||new Set(check.attempted).size!==check.attempted.length||new Set(check.completeSources).size!==check.completeSources.length||!check.attempted.every(x=>bounded(x))||!check.completeSources.every(x=>check.attempted.includes(x))||!bounded(check.reason)||!['complete','partial','denied'].includes(check.status)||check.status==='complete'&&(check.checkedThrough!==check.through||check.completeSources.length!==check.attempted.length||!check.attempted.length)||check.status!=='complete'&&check.checkedThrough!==null)fail();
  const payloadDigest=digest(batch);
  return this.db.transaction(tx=>{
   this.allowed(c,true);
   const existing=tx.get<{payload:string}>('SELECT payload FROM research_checks WHERE scope_key=? AND topic_id=? AND check_id=?',k,id,check.checkId);
   if(existing){const current=this.snapshot(c,id);if(JSON.parse(existing.payload).digest!==payloadDigest||current.epoch!==token.epoch||current.relationshipEpoch!==token.relationshipEpoch||current.recoveryEpoch!==token.recoveryEpoch||current.policyRevision!==token.policyRevision||current.scopeKey!==token.scopeKey)fail();return current;}
   if(!this.isCurrent(c,token))fail();
   const denied=(kind:string,id:string)=>!!tx.get('SELECT 1 FROM research_denials WHERE scope_key=? AND kind=? AND target_id=?',k,kind,id);if(denied('topic',id)||sources.some(s=>denied('source',s.sourceId)||denied('source',s.revisionId))||claims.some(cl=>denied('claim',cl.claimId)||denied('claim',cl.revisionId)))fail();
   tx.run('INSERT OR IGNORE INTO research_scopes VALUES (?,?,0,?,?)',k,c.scope.relationshipId,now,c.recoveryEpoch);
   const old=this.topic(c,id);
   if(old){const prior=JSON.parse(old.payload) as ResearchTopic;if(prior.edition!==topic.edition||prior.boundary!==topic.boundary||prior.language!==topic.language||prior.purpose!==topic.purpose)fail();}
   tx.run('INSERT INTO research_topics VALUES (?,?,?,?,?,?,?) ON CONFLICT(scope_key,topic_id) DO UPDATE SET revision=excluded.revision,title=excluded.title,payload=excluded.payload',k,id,token.revision+1,c.policyRevision,topic.title,topic.edition,JSON.stringify(topic));
   for(const s of sources){
    if(!fields(s,'sourceId revisionId family publisher title url canonicalUrl locator edition language sourceType publishedAt updatedAt retrievedAt checkedAt digest extractor rightsPolicy rightsUntil rights etag lastModified')||s.etag!==undefined&&!bounded(s.etag,256)||s.lastModified!==undefined&&!bounded(s.lastModified,256)||!opaque(s.sourceId)||!opaque(s.revisionId)||s.edition!==topic.edition||s.language!==topic.language||![s.family,s.publisher,s.title,s.locator,s.sourceType,s.extractor,s.rightsPolicy].every(v=>bounded(v))||!validUrl(s.url)||/\/Special:PermanentLink\//iu.test(s.url)&&!s.canonicalUrl||s.canonicalUrl!==undefined&&(!bounded(s.canonicalUrl,2048)||!validUrl(s.canonicalUrl))||!nullable(s.publishedAt)||!nullable(s.updatedAt)||!finite(s.checkedAt)||!finite(s.retrievedAt)||s.checkedAt>s.retrievedAt||s.retrievedAt>now||!nullable(s.rightsUntil)||s.rightsUntil!==null&&s.rightsUntil<=now||!['derived','metadata'].includes(s.rights)||!(/^[0-9a-f]{64}$/.test(s.digest)))fail();
    const keys=sourceKeys(k,s);if(keys.some(key=>tx.get('SELECT 1 FROM research_identity_denials WHERE scope_key=? AND identity_digest=?',k,key)))fail();
    this.insertImmutable(tx,'research_sources','scope_key=? AND topic_id=? AND revision_id=?',[k,id,s.revisionId],s,'INSERT INTO research_sources VALUES (?,?,?,?,?,?,?,?,?)',[k,id,s.revisionId,s.sourceId,s.rightsUntil,...keys]);
   }
   for(const cl of claims){
    if(!fields(cl,'claimId revisionId statement subject predicate value unit edition effectiveFrom effectiveUntil asOf checkedAt uncertainty spoilerClass epistemicClass verificationMode nextCheckAt usableUntil purgeAfter supersedes sourceLineage')||!validClaimLineage(cl,c.requireSourceLineage)||cl.unit!==undefined&&!bounded(cl.unit,128)||cl.supersedes!==undefined&&!opaque(cl.supersedes)||!opaque(cl.claimId)||!opaque(cl.revisionId)||cl.edition!==topic.edition||cl.spoilerClass!=='none'&&!c.allowSpoiler?.(cl.spoilerClass)||![cl.statement,cl.subject,cl.predicate,cl.value,cl.uncertainty,cl.spoilerClass,cl.epistemicClass].every(v=>bounded(v))||!nullable(cl.effectiveFrom)||!nullable(cl.effectiveUntil)||cl.effectiveFrom!==null&&cl.effectiveUntil!==null&&cl.effectiveFrom>=cl.effectiveUntil||!finite(cl.asOf)||!finite(cl.checkedAt)||cl.asOf>now||cl.checkedAt>now||![cl.nextCheckAt,cl.usableUntil,cl.purgeAfter].every(nullable)||cl.verificationMode==='on_change'&&!c.fixedEdition||cl.verificationMode==='time_bounded'&&[cl.nextCheckAt,cl.usableUntil,cl.purgeAfter].some(v=>v===null)||!['on_change','time_bounded'].includes(cl.verificationMode)||min(cl.usableUntil,cl.purgeAfter)<=now)fail();
    const keys=claimKeys(k,cl);if(keys.some(key=>tx.get('SELECT 1 FROM research_identity_denials WHERE scope_key=? AND identity_digest=?',k,key)))fail();
    const edges=evidence.filter(e=>e.claimRevision===cl.revisionId);if(!edges.some(e=>e.stance==='support')||cl.sourceLineage!==undefined&&edges.some(e=>e.stance==='support'&&e.disposition!=='paraphrased'))fail();
    for(const e of edges){const r=tx.get<{payload:string}>('SELECT payload FROM research_sources WHERE scope_key=? AND topic_id=? AND revision_id=?',k,id,e.sourceRevision);const source=r&&JSON.parse(r.payload) as ResearchSource;if(!fields(e,'claimRevision sourceRevision locator stance disposition entailment')||!source||source.rights!=='derived'||source.checkedAt<cl.checkedAt||min(source.rightsUntil)<=now||!bounded(e.locator)||!bounded(e.entailment)||!['paraphrased','quoted'].includes(e.disposition)||!['support','challenge'].includes(e.stance))fail();}
    const prior=tx.get<{payload:string;revision_id:string}>('SELECT payload,revision_id FROM research_claims WHERE scope_key=? AND topic_id=? AND claim_id=? AND active=1',k,id,cl.claimId);
    if(prior&&prior.revision_id!==cl.revisionId){if(cl.supersedes!==prior.revision_id)fail();tx.run('UPDATE research_claims SET active=0 WHERE scope_key=? AND topic_id=? AND revision_id=?',k,id,prior.revision_id);}
    this.insertImmutable(tx,'research_claims','scope_key=? AND topic_id=? AND revision_id=?',[k,id,cl.revisionId],cl,'INSERT INTO research_claims VALUES (?,?,?,?,?,?,?,1,?,?,?)',[k,id,cl.revisionId,cl.claimId,digest([norm(cl.subject),norm(cl.predicate),norm(cl.edition)]),keys[0],keys[1],cl.usableUntil,cl.purgeAfter]);
    for(const e of edges)this.insertImmutable(tx,'research_edges','scope_key=? AND topic_id=? AND claim_revision=? AND source_revision=?',[k,id,e.claimRevision,e.sourceRevision],e,'INSERT INTO research_edges VALUES (?,?,?,?,?)',[k,id,e.claimRevision,e.sourceRevision]);
    const sourceExpiry=tx.get<{deadline:number|null}>('SELECT min(s.rights_until) AS deadline FROM research_edges e JOIN research_sources s ON s.scope_key=e.scope_key AND s.topic_id=e.topic_id AND s.revision_id=e.source_revision WHERE e.scope_key=? AND e.topic_id=? AND e.claim_revision=?',k,id,cl.revisionId)?.deadline;
    const expiry=min(cl.nextCheckAt,cl.usableUntil,cl.purgeAfter,cl.effectiveUntil,sourceExpiry);
    if(expiry>now)tx.run('INSERT OR IGNORE INTO research_projection(scope_key,topic_id,claim_revision,content,usable_until,effective_from,fixed) SELECT scope_key,topic_id,revision_id,?,?,?,? FROM research_claims WHERE scope_key=? AND topic_id=? AND revision_id=? AND active=1',cl.statement.normalize('NFC'),expiry===Number.MAX_SAFE_INTEGER?null:expiry,cl.effectiveFrom,cl.verificationMode==='on_change'?1:0,k,id,cl.revisionId);
   }
   if(evidence.some(e=>!claims.some(cl=>cl.revisionId===e.claimRevision)))fail();
   tx.run('INSERT INTO research_checks VALUES (?,?,?,?)',k,id,check.checkId,JSON.stringify({...check,digest:payloadDigest}));
   let bytes=0;for(const [table,cap] of Object.entries(limits).filter(([name])=>name!=='bytes')){const r=tx.get<{n:number;b:number}>(`SELECT count(*) AS n,coalesce(sum(length(CAST(payload AS BLOB))),0) AS b FROM research_${table} WHERE scope_key=?`,k)!;if(r.n>cap)fail();bytes+=r.b;}
   bytes+=tx.get<{b:number}>('SELECT coalesce(sum(length(CAST(payload AS BLOB))),0) AS b FROM research_edges WHERE scope_key=?',k)!.b;
   if(bytes>limits.bytes||!c.current())fail();tx.run('UPDATE research_scopes SET clock_ms=? WHERE scope_key=?',now,k);return this.snapshot(c,id);
  });
 }
 read(c:ResearchContext,topicId:string,options:{historicalAt?:number;offset?:number;limit?:number;match?:string;claimRevision?:string}={}){
  const token=this.snapshot(c,topicId),row=this.topic(c,topicId);if(!row)return undefined;
  const topic=JSON.parse(row.payload) as ResearchTopic,k=token.scopeKey,now=this.now(),at=options.historicalAt??now;
  if(!finite(at)||at>now)fail();const historical=options.historicalAt!==undefined;
  const rows=options.claimRevision?this.db.readAll<ClaimRow>('SELECT active,payload FROM research_claims WHERE scope_key=? AND topic_id=? AND qualified_key=(SELECT qualified_key FROM research_claims WHERE scope_key=? AND topic_id=? AND revision_id=?) AND (purge_after IS NULL OR purge_after>?) ORDER BY revision_id',k,topicId,k,topicId,options.claimRevision,now):this.db.readAll<ClaimRow>('SELECT active,payload FROM research_claims WHERE scope_key=? AND topic_id=? AND (purge_after IS NULL OR purge_after>?) ORDER BY revision_id',k,topicId,now);
  const result:ViewClaim[]=[];let spoilerWithheld=false;
  const hasDenials=!!this.db.readGet('SELECT 1 FROM research_identity_denials WHERE scope_key=? LIMIT 1',k);
  for(const r of rows){const cl=JSON.parse(r.payload) as ResearchClaim;if(cl.verificationMode==='on_change'&&!c.fixedEdition||!historical&&(!r.active||min(cl.nextCheckAt,cl.usableUntil)<=now)||cl.effectiveFrom!==null&&at<cl.effectiveFrom||cl.effectiveUntil!==null&&at>=cl.effectiveUntil)continue;
   if(cl.spoilerClass!=='none'&&!c.allowSpoiler?.(cl.spoilerClass)){spoilerWithheld=true;continue;}
   if(!validClaimLineage(cl,c.requireSourceLineage))continue;
   if(hasDenials&&claimKeys(k,cl).some(d=>this.db.readGet('SELECT 1 FROM research_identity_denials WHERE scope_key=? AND identity_digest=?',k,d)))continue;
   const edges=this.db.readAll<{edge:string;source:string}>('SELECT e.payload AS edge,s.payload AS source FROM research_edges e JOIN research_sources s ON s.scope_key=e.scope_key AND s.topic_id=e.topic_id AND s.revision_id=e.source_revision WHERE e.scope_key=? AND e.topic_id=? AND e.claim_revision=? AND (s.rights_until IS NULL OR s.rights_until>?)',k,topicId,cl.revisionId,now);
   const sources=edges.map(e=>JSON.parse(e.source) as ResearchSource), evidence=edges.map(e=>JSON.parse(e.edge) as ResearchEvidence);if(!evidence.some(e=>e.stance==='support')||cl.sourceLineage!==undefined&&evidence.some(e=>e.stance==='support'&&e.disposition!=='paraphrased')||edges.length!==this.db.readGet<{n:number}>('SELECT count(*) AS n FROM research_edges WHERE scope_key=? AND topic_id=? AND claim_revision=?',k,topicId,cl.revisionId)?.n)continue;
   const seenBytes=new Set<string>(),families:string[]=[];for(const s of sources)if(evidence.some(e=>e.sourceRevision===s.revisionId&&e.stance==='support')&&!seenBytes.has(s.digest)&&!families.includes(s.family)){seenBytes.add(s.digest);families.push(s.family);}
   const serveUntil=min(cl.purgeAfter,...sources.map(s=>s.rightsUntil),historical?null:cl.effectiveUntil,historical?null:cl.usableUntil,historical?null:cl.nextCheckAt);
   result.push({...cl,sources,evidence,families,status:historical?'historical':'current',serveUntil});
  }
  for(const a of result)if(a.evidence.some(e=>e.stance==='challenge')||result.some(b=>a!==b&&norm(a.subject)===norm(b.subject)&&norm(a.predicate)===norm(b.predicate)&&norm(a.value)!==norm(b.value))){a.status='conflict';}
  const selected=options.claimRevision?result.filter(r=>r.revisionId===options.claimRevision):options.match?result.filter(r=>r.statement.toLowerCase().includes(options.match!.toLowerCase())):result;const offset=Math.max(0,Math.min(options.offset??0,limits.claims)),limit=Math.max(1,Math.min(options.limit??32,32)),page=selected.slice(offset,offset+limit);
  const checks=this.db.readAll<{payload:string}>('SELECT payload FROM research_checks WHERE scope_key=? AND topic_id=? ORDER BY rowid DESC LIMIT 32',k,topicId).map(r=>{const {digest:_,...rest}=JSON.parse(r.payload);return rest as ResearchCheck;});
  token.serveUntil=min(...page.map(r=>r.serveUntil));if(!this.isCurrent(c,token))fail();
  const metadata=this.db.readAll<{payload:string}>('SELECT payload FROM research_sources WHERE scope_key=? AND topic_id=? AND (rights_until IS NULL OR rights_until>?) ORDER BY revision_id LIMIT 32',k,topicId,now).map(r=>JSON.parse(r.payload) as ResearchSource);
  token.serveUntil=min(token.serveUntil,...metadata.map(s=>s.rightsUntil));if(!this.isCurrent(c,token))fail();
  return {topic,token,claims:page,checks,sources:metadata,gaps:spoilerWithheld?['Additional claims withheld by the spoiler boundary.']:[],hasMore:offset+limit<selected.length};
 }
 /** A bounded ephemeral bridge for the existing compiler. Never write this brief
  * or its compiled candidates into the legacy artifact/FTS tables: the caller
  * must retain the research token and recheck it at actual disclosure. */
 briefProjection(c:ResearchContext,topicId:string,configurationRef:string):{brief:UnderstandingRecord;token:ResearchToken}|undefined{
  const view=this.read(c,topicId);if(!view)return undefined;
  const sources=new Map<string,ResearchSource>(),claims:Record<string,unknown>[]=[];
  for(const cl of view.claims){
   // The legacy compiler cannot faithfully represent all current conflict/uncertainty qualifiers.
   if(cl.status!=='current'||cl.edition.length>500||cl.spoilerClass!=='none'&&cl.spoilerClass!=='premise'&&cl.spoilerClass!=='withinDeclaredProgress')continue;
   const text=cl.statement+' [Qualification: '+cl.uncertainty+']';if(text.length>2000)continue;
   const support=cl.sources.filter(s=>cl.evidence.some(e=>e.sourceRevision===s.revisionId&&e.stance==='support'));
   if(!support.length||new Set([...sources.keys(),...support.map(s=>s.revisionId)]).size>8)continue;
   for(const s of support)sources.set(s.revisionId,s);
   claims.push({claimId:uuid([view.token.scopeKey,topicId,cl.revisionId]),text,sourceRefs:support.map(s=>'research-source:'+s.revisionId),qualifier:'attributed',versionScope:cl.edition,spoilerClass:cl.spoilerClass==='none'?'none':'withinDeclaredProgress',contradictionRefs:[]});
  }
  if(!claims.length)return undefined;
  const now=this.clock(),token={...view.token,serveUntil:min(view.token.serveUntil,now+600000)};
  const brief:UnderstandingRecord={...c.scope,schemaVersion:'1.0.0',recordType:'topicBrief',briefId:uuid([view.token.scopeKey,topicId,view.token.revision]),revision:view.token.revision,topicRef:'research:'+topicId,derived:true,status:'prepared',sources:[...sources.values()].map(s=>({sourceRef:'research-source:'+s.revisionId,sourceFamily:s.family,sourceRevision:s.revisionId,retrievedAt:new Date(s.retrievedAt).toISOString(),kind:'publicTopicSource',reliability:'unknown',reliabilityBasis:'Scoped checked claim with retained source attribution; no independent consensus asserted.',policyRef:s.rightsPolicy})),claims,aliasClaims:[],knowledgeGaps:[...view.gaps,...(view.checks.some(ch=>ch.status!=='complete')?['Coverage may be incomplete.']:[]),...(view.claims.some(cl=>cl.status==='conflict')?['Conflicting claims excluded from this brief.']:[]),...(view.hasMore?['Additional claims omitted from this bounded brief.']:[])],deeperMaterialRefs:[],builtAt:new Date(now).toISOString(),freshUntil:new Date(token.serveUntil).toISOString(),compilerRef:'research-library:1',dependencyRefs:[...sources.keys()].map(s=>'research-source:'+s),configurationRef};
  if(!validator.validate('https://lifestream.dev/contracts/personal-understanding/1.0.0#/$defs/TopicBrief',brief).valid||!this.isCurrent(c,token))return undefined;
  return {brief,token};
 }
 /** Indexed scoped candidate selection. Never return FTS snippets or rank; recheck the exact claim on the current owner. */
 search(c:ResearchContext,query:string){
  this.allowed(c);const now=this.clock();if(!bounded(query,128))return [];
  const k=keyOf(c.scope),scope=this.state(c),relationship=this.relationship(c);if(relationship?.recovery_epoch!=null&&relationship.recovery_epoch!==c.recoveryEpoch)fail();if(!scope)return [];if(scope.recovery_epoch!==c.recoveryEpoch||scope.clock_ms>now)fail();
  const terms=[...new Set(query.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]{1,40}/gu)??[])].slice(0,12);
  if(!terms.length)return [];
  const match=`scope_key:"${k}" AND content:(${terms.map(t=>`"${t}"`).join(' AND ')})`;
  const rows=this.db.readAll<{topic_id:string;claim_revision:string|null}>('SELECT p.topic_id,p.claim_revision FROM research_projection_fts JOIN research_projection p ON p.projection_id=research_projection_fts.rowid JOIN research_topics t ON t.scope_key=p.scope_key AND t.topic_id=p.topic_id WHERE research_projection_fts MATCH ? AND p.scope_key=? AND t.policy_revision=? AND (p.usable_until IS NULL OR p.usable_until>?) AND (p.effective_from IS NULL OR p.effective_from<=?) AND (p.fixed=0 OR ?=1) LIMIT 64',match,k,c.policyRevision,now,now,c.fixedEdition?1:0);
  const hits: {topic:ResearchTopic;token:ResearchToken}[]=[];
  for(const r of rows){if(hits.length>=32)break;if(hits.some(h=>h.topic.topicId===r.topic_id))continue;
   if(!r.claim_revision){const token=this.snapshot(c,r.topic_id),row=this.topic(c,r.topic_id);if(row&&this.isCurrent(c,token))hits.push({topic:JSON.parse(row.payload) as ResearchTopic,token});continue;}
   const view=this.read(c,r.topic_id,{claimRevision:r.claim_revision});
   if(view&&(!r.claim_revision||view.claims.some(cl=>cl.revisionId===r.claim_revision))&&this.isCurrent(c,view.token))hits.push({topic:view.topic,token:view.token});
  }
  return hits;
 }
 /** Every read enforces expiry without waiting for this bounded cleanup. */
 cleanupExpired(){if(!this.db.readGet("SELECT 1 FROM sqlite_master WHERE name='research_scopes'"))return;let time:number;try{time=this.clock();}catch{return;}this.db.transaction(tx=>{tx.run('DELETE FROM research_projection WHERE projection_id IN (SELECT projection_id FROM research_projection WHERE usable_until<=? LIMIT 128)',time);tx.run('DELETE FROM research_claims WHERE rowid IN (SELECT rowid FROM research_claims WHERE purge_after<=? LIMIT 128)',time);tx.run('DELETE FROM research_claims WHERE rowid IN (SELECT c.rowid FROM research_claims c JOIN research_edges e ON e.scope_key=c.scope_key AND e.topic_id=c.topic_id AND e.claim_revision=c.revision_id JOIN research_sources s ON s.scope_key=e.scope_key AND s.topic_id=e.topic_id AND s.revision_id=e.source_revision WHERE s.rights_until<=? LIMIT 128)',time);tx.run('DELETE FROM research_sources WHERE rowid IN (SELECT s.rowid FROM research_sources s WHERE s.rights_until<=? AND NOT EXISTS (SELECT 1 FROM research_edges e WHERE e.scope_key=s.scope_key AND e.topic_id=s.topic_id AND e.source_revision=s.revision_id) LIMIT 128)',time);});}
 /** Pure identity calculators for the authenticated host's transient acquisition fence. */
 static sourceIdentityDigests(scope:UnderstandingScope,source:Parameters<typeof sourceKeys>[1]):readonly string[]{return sourceKeys(keyOf(scope),source);}
 static claimIdentityDigests(scope:UnderstandingScope,claim:Parameters<typeof claimKeys>[1]):readonly string[]{return claimKeys(keyOf(scope),claim);}
 static statementIdentityDigest(scope:UnderstandingScope,edition:string,statement:string):string{return statementKeys(keyOf(scope),edition,statement)[0];}
 static statementIdentityDigests(scope:UnderstandingScope,edition:string,statement:string):readonly string[]{return statementKeys(keyOf(scope),edition,statement);}
 /** Capture payload-free scoped identity digests before journal publication. */
 static exclusionReceiptValid(scope:UnderstandingScope,target:ResearchExclusion):boolean{return validTaggedReceipt(keyOf(scope),target);}
 scopeLineageCurrent(scope:UnderstandingScope):boolean{const k=keyOf(scope);try{return !this.db.readGet('SELECT 1 FROM research_identity_denials WHERE scope_key=? AND identity_digest=?',k,unresolvedLineageKey(k));}catch{return false;}}
 static exclusionDigests(tx:Pick<Transaction,'all'>,scope:UnderstandingScope,target:ResearchExclusion,captureReceipt=false):string[]{
  const k=keyOf(scope);
  const claims=target.kind==='claim'?tx.all<{claim_id:string;revision_id:string;identity_key:string;statement_key:string;payload:string}>('SELECT claim_id,revision_id,identity_key,statement_key,payload FROM research_claims WHERE scope_key=? AND (claim_id=? OR revision_id=?) LIMIT 2049',k,target.id,target.id):[];
  if(claims.length>limits.claims)fail();
  const rows=target.kind==='claim'?claims.flatMap(r=>[r.identity_key,r.statement_key,...claimKeys(k,JSON.parse(r.payload) as ResearchClaim)]):target.kind==='source'?tx.all<{representation_key:string;bytes_key:string;family_digest_key:string}>('SELECT representation_key,bytes_key,family_digest_key FROM research_sources WHERE scope_key=? AND (source_id=? OR revision_id=?)',k,target.id,target.id).flatMap(r=>[r.representation_key,r.bytes_key,r.family_digest_key]):[];
  const keys=[...new Set(rows)].sort();
  // Journal admission alone may attest completeness, before any deletion.
  // Replay never creates or replaces the original receipt.
  if(captureReceipt&&taggedExclusion(target)){
   if(!taggedIdentity(target.id)||!claims.length||claims.some(r=>{const cl=JSON.parse(r.payload) as ResearchClaim,derived=claimKeys(k,cl);return cl.claimId!==r.claim_id||cl.revisionId!==r.revision_id||!validClaimLineage(cl,true)||r.identity_key!==derived[0]||r.statement_key!==derived[1];}))fail();
   if(keys.length>=8192)fail();return [...keys,lineageReceipt(k,target,keys)];
  }
  return keys;
 }
 /** Owner-local status; logical denial is transactional, physical sanitization is not asserted. */
 pendingPhysicalPurge(c:ResearchContext){this.allowed(c);const k=keyOf(c.scope);return {logical:'fenced',physical:'notVerified',pending:this.db.readGet('SELECT 1 FROM research_denials WHERE scope_key=? LIMIT 1',k)!==undefined||this.relationship(c)!==undefined};}
 /** Called only after the existing external recovery journal has admitted this exact opaque target. */
 static applyExclusion(tx:Transaction,scope:UnderstandingScope,target:ResearchExclusion,recoveryEpoch:string,now:number){
  if(!opaque(target.id)||!['topic','source','claim'].includes(target.kind))fail();
  const k=keyOf(scope);tx.run('UPDATE research_relationship_fences SET recovery_epoch=? WHERE relationship_id=?',recoveryEpoch,scope.relationshipId);tx.run('INSERT OR IGNORE INTO research_scopes VALUES (?,?,0,?,?)',k,scope.relationshipId,now,recoveryEpoch);
  const prior=tx.get('SELECT 1 FROM research_denials WHERE scope_key=? AND kind=? AND target_id=?',k,target.kind,target.id);const digests=[...new Set([...(target.identityDigests??[]),...ResearchLibrary.exclusionDigests(tx,scope,target),...(validTaggedReceipt(k,target)?[]:[unresolvedLineageKey(k)])])];if(digests.length>8192||digests.some(d=>!/^[a-f0-9]{64}$/.test(d)))fail();
  const deniedKeys=new Set(digests);
  // Existing claims are immutable and scoped to a hard 2048-row cap. Scan that owner only
  // at exclusion/replay (never on the speech hot path), including historical revisions.
  const overlap=target.kind==='claim'?tx.all<{topic_id:string;revision_id:string;payload:string}>('SELECT topic_id,revision_id,payload FROM research_claims WHERE scope_key=? LIMIT 2049',k):[];
  if(overlap.length>limits.claims)fail();
  const affected=overlap.filter(r=>claimKeys(k,JSON.parse(r.payload) as ResearchClaim).some(d=>deniedKeys.has(d)));
  if(prior&&!affected.length&&digests.every(d=>tx.get('SELECT 1 FROM research_identity_denials WHERE scope_key=? AND identity_digest=?',k,d))){tx.run('UPDATE research_scopes SET recovery_epoch=? WHERE scope_key=?',recoveryEpoch,k);return;}
  for(const d of digests)tx.run('INSERT OR IGNORE INTO research_identity_denials VALUES (?,?)',k,d);
  tx.run('INSERT OR IGNORE INTO research_denials VALUES (?,?,?)',k,target.kind,target.id);
  if(target.kind!=='topic')tx.run('DELETE FROM research_checks WHERE scope_key=?',k);
  if(target.kind==='topic')tx.run('DELETE FROM research_topics WHERE scope_key=? AND topic_id=?',k,target.id);
  else if(target.kind==='claim'){
   for(const row of affected)tx.run('DELETE FROM research_claims WHERE scope_key=? AND topic_id=? AND revision_id=?',k,row.topic_id,row.revision_id);
   tx.run('DELETE FROM research_claims WHERE scope_key=? AND (claim_id=? OR revision_id=? OR identity_key IN (SELECT identity_digest FROM research_identity_denials WHERE scope_key=research_claims.scope_key) OR statement_key IN (SELECT identity_digest FROM research_identity_denials WHERE scope_key=research_claims.scope_key))',k,target.id,target.id);
  }
  else {
   tx.run('DELETE FROM research_claims WHERE scope_key=? AND EXISTS (SELECT 1 FROM research_edges e JOIN research_sources s ON s.scope_key=e.scope_key AND s.topic_id=e.topic_id AND s.revision_id=e.source_revision WHERE e.scope_key=research_claims.scope_key AND e.topic_id=research_claims.topic_id AND e.claim_revision=research_claims.revision_id AND (s.source_id=? OR s.revision_id=? OR s.representation_key IN (SELECT identity_digest FROM research_identity_denials WHERE scope_key=s.scope_key) OR s.bytes_key IN (SELECT identity_digest FROM research_identity_denials WHERE scope_key=s.scope_key) OR s.family_digest_key IN (SELECT identity_digest FROM research_identity_denials WHERE scope_key=s.scope_key)))',k,target.id,target.id);
   tx.run('DELETE FROM research_sources WHERE scope_key=? AND (source_id=? OR revision_id=? OR representation_key IN (SELECT identity_digest FROM research_identity_denials WHERE scope_key=research_sources.scope_key) OR bytes_key IN (SELECT identity_digest FROM research_identity_denials WHERE scope_key=research_sources.scope_key) OR family_digest_key IN (SELECT identity_digest FROM research_identity_denials WHERE scope_key=research_sources.scope_key))',k,target.id,target.id);
  }
  tx.run('UPDATE research_scopes SET epoch=epoch+1,recovery_epoch=?,clock_ms=max(clock_ms,?) WHERE scope_key=?',recoveryEpoch,now,k);
  tx.run('UPDATE research_topics SET revision=revision+1 WHERE scope_key=?',k);
 }
 static purgeRelationship(tx:Transaction,relationshipId:string,recoveryEpoch?:string){if(!tx.get("SELECT 1 FROM sqlite_master WHERE name='research_scopes'"))return;tx.run('INSERT INTO research_relationship_fences VALUES (?,1,?) ON CONFLICT(relationship_id) DO UPDATE SET epoch=epoch+1,recovery_epoch=coalesce(excluded.recovery_epoch,recovery_epoch)',relationshipId,recoveryEpoch??null);tx.run('UPDATE research_scopes SET epoch=epoch+1,recovery_epoch=coalesce(?,recovery_epoch) WHERE relationship_id=?',recoveryEpoch??null,relationshipId);tx.run('DELETE FROM research_topics WHERE scope_key IN (SELECT scope_key FROM research_scopes WHERE relationship_id=?)',relationshipId);}
}
