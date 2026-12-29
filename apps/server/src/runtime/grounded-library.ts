import {createHash} from 'node:crypto';
import type {ResearchLibrary,ResearchToken,ResearchSource,ResearchClaim,ResearchEvidence} from '@lifestream/storage-sqlite';
import {reviewedPremiseExtractor} from './research-acquisition.ts';
import {groundedTopicIdentity,type GroundedResearchPorts} from './grounded-research.ts';

const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Bind snapshot before outbound work. Never write source bodies. A prepared
 * result can neither replace a changed topic revision nor claim complete
 * temporal coverage merely because one read returned. */
export function groundedLibraryPorts(library:ResearchLibrary):Pick<GroundedResearchPorts,'readSaved'|'saveChecked'|'freshCurrent'> {
  type Pending={token:ResearchToken;current:()=>boolean;sources?:readonly ResearchSource[];claims?:readonly ResearchClaim[]};
  // The resolver creates a distinct signal per turn, preserved when it narrows
  // a date interval. Interleaved reads cannot consume another turn's snapshot.
  const pending=new WeakMap<AbortSignal,Map<string,Pending>>();
  return {
    readSaved(topic,authority,input){
      const c=authority.libraryContext;
      if(!c||!c.allowRead)return null;
      const current=()=>!input.signal.aborted&&input.current()&&authority.current();
      const context={...c,current,allowSpoiler:(value:string)=>value==='none'||value==='premise'||value==='full'&&authority.spoilerBoundary==='full'};
      try {
        const topicId=groundedTopicIdentity(topic,authority.spoilerBoundary);
        const token=library.snapshot(context,topicId);
        const records=pending.get(input.signal)??new Map<string,Pending>();
        const state:Pending={token,current:()=>current()&&library.isCurrent(context,token)};
        records.set(input.interactionId,state);pending.set(input.signal,records);
        const view=library.read(context,topicId,input.historicalAt===undefined?{}:{historicalAt:input.historicalAt});
        if(!view)return null;
        state.sources=view.claims.flatMap(claim=>claim.sources);
        state.claims=view.claims;
        const evidence=new Map<string,ResearchSource>();
        const clauses=view.claims.flatMap(claim=>{
          if(claim.status!==(input.historicalAt===undefined?'current':'historical')||input.historicalAt!==undefined&&!topic.fixedEdition&&claim.effectiveFrom===null||claim.edition!==topic.edition||authority.spoilerBoundary==='premise'&&claim.spoilerClass!=='premise')return [];
          const support=claim.evidence.find(e=>e.stance==='support'&&claim.sources.some(source=>source.revisionId===e.sourceRevision&&authority.savedAdmits?.(source)));
          const source=claim.sources.find(s=>s.revisionId===support?.sourceRevision);
          if(!support||!source||claim.spoilerClass==='premise'&&!reviewedPremiseExtractor(source.extractor))return [];
          const clause={id:claim.revisionId,text:claim.statement,...(claim.sourceLineage?{sourceLineage:claim.sourceLineage}:{}),sourceId:source.sourceId,sourceRevision:source.revisionId,locator:support.locator,citation:{title:source.title,url:source.url},fact:{subject:claim.subject,predicate:claim.predicate,value:claim.value,...(claim.unit===undefined?{}:{unit:claim.unit}),...(claim.effectiveFrom===null?{}:{effectiveFrom:claim.effectiveFrom}),...(claim.effectiveUntil===null?{}:{effectiveUntil:claim.effectiveUntil})}};
          if(authority.claimAdmits&&!authority.claimAdmits(clause))return [];
          evidence.set(clause.id,source);
          return [clause];
        });
        const order=(locator:string)=>Number(/;order=(\d+)$/u.exec(locator)?.[1]??Number.MAX_SAFE_INTEGER);
        clauses.sort((a,b)=>order(a.locator)-order(b.locator)||(a.fact.effectiveFrom??0)-(b.fact.effectiveFrom??0));
        const isCurrent=()=>current()&&library.isCurrent(context,view.token);
        const checkedIntervals=view.checks.filter(check=>check.status==='complete' &&
          Number.isSafeInteger(check.from)&&Number.isSafeInteger(check.through)&&check.from>=0&&
          check.through>check.from&&check.through<=Date.now()&&check.checkedThrough===check.through&&
          check.completeSources.length>0&&new Set(check.completeSources).size===check.completeSources.length&&
          check.completeSources.every(id=>check.attempted.includes(id)&&
            clauses.some(clause=>clause.sourceRevision===id)))
          .map(({from,through})=>({from,through}));
        return {clauses,complete:false,exactParagraphText:true,checkedIntervals,isCurrent,admits:clause=>{
          const source=evidence.get(clause.id);
          return !!source && source.revisionId===clause.sourceRevision && isCurrent() &&
            authority.savedAdmits?.(source)===true &&
            clauses.some(c=>c.id===clause.id&&c.text===clause.text&&c.locator===clause.locator&&c.sourceId===clause.sourceId) &&
            (!authority.claimAdmits||authority.claimAdmits(clause)) && isCurrent();
        }};
      }catch{return null;}
    },
    freshCurrent(input){
      const state=pending.get(input.signal)?.get(input.interactionId);
      return !state||state.current();
    },
    saveChecked(topic,authority,input,checked,coverage){
      const records=pending.get(input.signal),previous=records?.get(input.interactionId),token=previous?.token;
      records?.delete(input.interactionId);
      const c=authority.libraryContext;
      if(!c?.allowSave||!token)return;
      if(!previous.current() || token.topicId!==groundedTopicIdentity(topic,authority.spoilerBoundary) ||
          input.historicalAt!==undefined)return ()=>false;
      const fixed=topic.fixedEdition===true&&c.fixedEdition;
      const timeBounded=Number.isSafeInteger(topic.freshnessMs)&&Number.isSafeInteger(topic.retentionMs)&&topic.freshnessMs!>0&&topic.retentionMs!>=topic.freshnessMs!;
      if(!fixed&&!timeBounded)return;
      const current=()=>!input.signal.aborted&&input.current()&&authority.current();
      const context={...c,current,allowSpoiler:(value:string)=>value==='none'||value==='premise'||value==='full'&&authority.spoilerBoundary==='full'};
      if(!current()||!library.isCurrent(context,token))return ()=>false;
      const now=Date.now(),sources=new Map<string,ResearchSource>(),claims:ResearchClaim[]=[],evidence:ResearchEvidence[]=[];
      const retainedRevisions=new Set<string>();
      for(const {clause,passage} of checked){
        if(!clause.fact||passage.rights.retain!=='passages'||passage.rights.use!=='passages'||
           passage.edition!==topic.edition || clause.sourceRevision!==passage.sourceRevisionId ||
           (authority.claimAdmits&&!authority.claimAdmits(clause)) || !authority.admits(passage)||passage.spoilerClass==='premise'&&!reviewedPremiseExtractor(passage.extractor))continue;
        const retrievedAt=Date.parse(passage.retrievedAt??'');
        if(!Number.isSafeInteger(retrievedAt)||retrievedAt>now)continue;
        const sourceId=hash(passage.sourceId),revisionId=hash(fixed?[passage.sourceRevisionId,passage.locator,passage.digest]:[passage.sourceRevisionId,passage.locator,passage.digest,retrievedAt]);
        const locator=passage.sourceRevisionId+':'+passage.locator;
        const existing=previous?.sources?.find(source=>source.revisionId===revisionId);
        const source:ResearchSource=existing??{sourceId,revisionId,family:passage.sourceFamily,publisher:passage.sourceFamily,title:passage.title,canonicalUrl:passage.canonicalUrl,url:/^mediawiki:en:\d+:\d+$/.test(passage.sourceRevisionId)?'https://en.wikipedia.org/wiki/Special:PermanentLink/'+passage.sourceRevisionId.split(':').at(-1):passage.canonicalUrl,locator,edition:topic.edition,language:'en',sourceType:'publicReference',publishedAt:null,updatedAt:passage.updatedAt?Date.parse(passage.updatedAt):null,retrievedAt,checkedAt:retrievedAt,digest:passage.digest,extractor:passage.extractor??'grounded-atomic-v1',rightsPolicy:passage.rights.policyRef,rightsUntil:null,rights:'derived'};
        if(!fixed&&(!Number.isSafeInteger(clause.fact.effectiveFrom)||clause.fact.effectiveFrom!>retrievedAt))continue;
        sources.set(revisionId,source);
        retainedRevisions.add(passage.sourceRevisionId);
        const normalized=(v:string)=>v.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
        const idPrefix=clause.sourceLineage?'derived-v1-':'';
        const claimId=idPrefix+hash([...([clause.fact.subject,clause.fact.predicate,clause.fact.value,clause.fact.unit??'',topic.edition].map(normalized)),clause.fact.effectiveFrom??null,clause.fact.effectiveUntil??null]),claimRevision=idPrefix+hash([claimId,revisionId,clause.text,source.checkedAt]);
        if(claims.some(c=>c.revisionId===claimRevision))continue;
        const prior=previous?.claims?.find(claim=>claim.claimId===claimId);
        if(prior?.revisionId===claimRevision)continue;
        claims.push({claimId,revisionId:claimRevision,statement:clause.text,...(clause.sourceLineage?{sourceLineage:clause.sourceLineage}:{}),subject:clause.fact.subject,predicate:clause.fact.predicate,value:clause.fact.value,...(clause.fact.unit===undefined?{}:{unit:clause.fact.unit}),edition:topic.edition,effectiveFrom:clause.fact.effectiveFrom??null,effectiveUntil:clause.fact.effectiveUntil??null,asOf:source.checkedAt,checkedAt:source.checkedAt,uncertainty:'Attributed to the checked source; independent corroboration not established.',spoilerClass:passage.spoilerClass,epistemicClass:'attributed',verificationMode:fixed?'on_change':'time_bounded',nextCheckAt:fixed?null:source.checkedAt+topic.freshnessMs!,usableUntil:fixed?null:source.checkedAt+topic.freshnessMs!,purgeAfter:fixed?null:source.checkedAt+topic.retentionMs!,...(prior?{supersedes:prior.revisionId}:{})});
        evidence.push({claimRevision,sourceRevision:revisionId,locator:passage.sourceRevisionId+':'+clause.locator,stance:'support',disposition:clause.sourceLineage?'paraphrased':'quoted',entailment:'Host-delimited complete source span with independent bounded support assessment.'});
      }
      if(!claims.length)return ()=>library.isCurrent(context,token);
      try {
        const complete=!!input.interval&&coverage?.complete===true&&coverage.checkedThrough===input.interval.through&&coverage.from===input.interval.from&&coverage.through===input.interval.through&&coverage.sourceRevisions.length>0&&
          new Set(coverage.sourceRevisions).size===coverage.sourceRevisions.length&&
          coverage.sourceRevisions.every(ref=>retainedRevisions.has(ref));
        const next=library.commit(context,token,{topic:{topicId:token.topicId,title:topic.publicTerms,aliases:[...topic.aliases],edition:topic.edition,language:'en',purpose:'answer',boundary:authority.spoilerBoundary},sources:[...sources.values()],claims,evidence,check:{checkId:hash(input.interactionId),from:input.interval?.from??Math.max(0,now-1),through:input.interval?.through??now,checkedThrough:complete?input.interval!.through:null,attempted:[...sources.keys()],completeSources:complete?[...sources.keys()]:[],status:complete?'complete':'partial',completedAt:now,reason:complete?'Complete interval attested by eligible provider and explicitly checked facets.':'Checked requested atomic facets; no claim of complete temporal coverage.'}});
        return ()=>current()&&library.isCurrent(context,next);
      }catch{return ()=>current()&&library.isCurrent(context,token);}
    }
  };
}
