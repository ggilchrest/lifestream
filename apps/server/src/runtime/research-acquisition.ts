import {createHash, randomUUID} from 'node:crypto';

/** Public terms are selected against an operator-owned catalog, never copied from a prompt. */
export type ResearchInterval = {from:string; through:string; jurisdiction:string};
export type ResearchLookupRequest = {scopeKey:string; topicRef:string; edition:string; publicTerms:string; purpose:'answer'; policyRevision:string; spoilerBoundary:'premise'|'full'; interval?:ResearchInterval; deadlineAt?:string};
export type ResearchRights = {policyRef:string; licenseUrl:string; use:'passages'|'referencesOnly'; retain:'none'|'references'|'passages';render?:'exactFixture'};
export type ResearchGrant = {policyRevision:string; scopeKey:string; mode:'off'|'providedOnly'|'approvedTopics'; approvedTopics:readonly string[]; allowedOrigins:readonly string[]; rights:ResearchRights; bounds?:{reads?:number; bytes?:number; readMs?:number; totalMs?:number; passageBytes?:number}};
export type ResearchPassage = {sourceId:string; sourceRevisionId:string; sourceFamily:string; title:string; canonicalUrl:string; revisionUrl:string; locator:string; edition:string; language:'en'; retrievedAt:string; updatedAt:string; rights:ResearchRights; text:string; digest:string; attribution:string; spoilerClass:'premise'|'full'};
/** The extracted representation, rather than the upstream revision URL,
 * changes when deterministic cleanup changes bytes. */
export const MEDIAWIKI_EXTRACTOR_REVISION='mediawiki-section-v3';
/** v2 fixed-edition retained claims already use the reviewed premise fence.
 * This compatibility basis is retention-only, never a conditional validator. */
export const MEDIAWIKI_RETAINED_POLICY_REVISION='mediawiki-section-v2';
export function reviewedPremiseExtractor(revision:string|undefined):boolean {
  return revision===MEDIAWIKI_RETAINED_POLICY_REVISION||revision===MEDIAWIKI_EXTRACTOR_REVISION;
}

export type ResearchReceipt = {lookupId:string; outcome:'denied'|'unavailable'|'partial'|'cancelled'; startedAt:string|null; finishedAt:string; reads:number; bytes:number; provider:'mediawiki'; reason:string; coalesced?:boolean};
export type ResearchValidator = {representationKey:string; sourceRevisionId:string; etag?:string; lastModified?:string};
export type ResearchSectionCoverage = {heading:string; status:'included'|'partial'|'missing'|'duplicate'|'empty'|'overBudget'|'blocked'; matchingHeadings:number; nestedHeadings:number; excludedHeadings:number; excludedBySpoiler:number; keptParagraphs:number; omittedParagraphs:number; omittedMarkup:number; overBudgetParagraphs:number};
export type ResearchLookupResult = {receipt:ResearchReceipt; passages:ResearchPassage[]; gaps:string[]; sectionCoverage:ResearchSectionCoverage[]; coverage:{requested:ResearchInterval|null; complete:false; checkedThrough:null; sourceRevisions:string[]}; validator?:ResearchValidator};
export type ResearchTopic = {topicRef:string; edition:string; publicTerms:string; pageTitle:string; sections:readonly {heading:string; spoilerClass:'premise'|'full'}[]; jurisdiction?:string};
export type ResearchLookupContext = {signal:AbortSignal; current:()=>boolean; onDispatch?:()=>void; previous?:{validator:ResearchValidator; passages:readonly ResearchPassage[]; sectionCoverage?:readonly ResearchSectionCoverage[]; gaps?:readonly string[]}};
export type ResearchRead = (url:URL, init:RequestInit)=>Promise<Response>;
const origin='https://en.wikipedia.org';
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const cap=(value:number|undefined, maximum:number)=>value===undefined?maximum:Number.isSafeInteger(value)&&value>0?Math.min(value,maximum):0;
const validDate=(s:string)=>typeof s==='string'&&Number.isFinite(Date.parse(s));
const titleSafe=(s:string)=>typeof s==='string'&&s.length<=160&&/^[\p{L}\p{N}][\p{L}\p{N} .,'’()&:!?\-–]*$/u.test(s)&&!s.includes(':');
const validETag=(s:unknown):s is string=>typeof s==='string'&&s.length<=256&&/^(?:W\/)?"[\x21\x23-\x7e]*"$/u.test(s);
const validLastModified=(s:unknown):s is string=>typeof s==='string'&&s.length<64&&validDate(s)&&new Date(s).toUTCString()===s;
const currentContext=(context:ResearchLookupContext)=>{try{return !context.signal.aborted&&context.current();}catch{return false;}};
const validAgent=(value:string|undefined)=>typeof value==='string'&&value.length<=256&&/^[A-Za-z][A-Za-z0-9._-]*\/[A-Za-z0-9._-]+ \([\x20-\x7e]+\)$/u.test(value);
function canonical(value:unknown):unknown {if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)]));return value;}
type Subscriber={context:ResearchLookupContext; deadline:number; settle:(result:ResearchLookupResult)=>void; joined:boolean; notified:boolean; dispose:()=>void};
type Flight={key:string; id:string; startedAt:string|null; controller:AbortController; subscribers:Set<Subscriber>};

/** No search of private terms, no arbitrary URL, no redirects, no credentials or cookies. */
export class ResearchAcquisition {
  private readonly catalog:readonly ResearchTopic[];
  private readonly read:ResearchRead;
  private readonly userAgent:string|undefined;
  private readonly flights=new Map<string,Flight>();
  constructor(catalog:readonly ResearchTopic[], read?:ResearchRead, userAgent?:string) {
    this.catalog=structuredClone(catalog);
    this.read=read??((url,init)=>fetch(url,init));
    // Only the trusted composition may configure outbound identity. Injected fixture ports may use the generic synthetic identity.
    this.userAgent=userAgent??(read?'LifestreamResearchFixture/1.0 (synthetic fixture)':undefined);
    if(this.catalog.length>256||this.catalog.some(t=>!titleSafe(t.pageTitle)||!titleSafe(t.publicTerms)||!t.topicRef||!t.edition||!t.sections.length||t.sections.length>16||new Set(t.sections.map(s=>s.heading)).size!==t.sections.length||t.sections.some(s=>!s.heading||s.heading.length>100||!['premise','full'].includes(s.spoilerClass))))throw new Error('Invalid research catalog');
  }
  async lookup(input:ResearchLookupRequest, authority:ResearchGrant, context:ResearchLookupContext):Promise<ResearchLookupResult> {
    const request=structuredClone(input),grant=structuredClone(authority);
    const deadline=request.deadlineAt?Date.parse(request.deadlineAt):Infinity;
    const terminal=(outcome:ResearchReceipt['outcome'],reason:string,flight?:Flight,joined=false):ResearchLookupResult=>({receipt:{lookupId:flight?.id??randomUUID(),outcome,startedAt:flight?.startedAt??null,finishedAt:new Date().toISOString(),reads:flight?.startedAt?1:0,bytes:0,provider:'mediawiki',reason,...(joined?{coalesced:true}:{})},passages:[],gaps:[reason],sectionCoverage:[],coverage:{requested:request.interval??null,complete:false,checkedThrough:null,sourceRevisions:[]}});
    if(!currentContext(context))return terminal('cancelled','The lookup is no longer current.');
    if(!request.scopeKey||request.scopeKey!==grant.scopeKey)return terminal('denied','Public passage lookup is not authorized.');
    if(Number.isNaN(deadline)||deadline<=Date.now())return terminal('unavailable','The lookup deadline has expired.');
    // Scope isolation: no branch observes any other scope's occupancy. Coalescing binds all request/authority and conditional representation data, except individual deadlines.
    const {deadlineAt:_,...logical}=request;
    const key=hash(JSON.stringify(canonical([logical,{...grant,approvedTopics:[...new Set(grant.approvedTopics)].sort(),allowedOrigins:[...new Set(grant.allowedOrigins)].sort()},context.previous??null])));
    let flight=this.flights.get(request.scopeKey);
    if(flight?.controller.signal.aborted){this.flights.delete(request.scopeKey);flight=undefined;}
    if(flight&&flight.key!==key)return terminal('unavailable','A different lookup is already active in this scope.');
    const joined=!!flight;
    if(!flight){flight={key,id:randomUUID(),startedAt:null,controller:new AbortController(),subscribers:new Set()};this.flights.set(request.scopeKey,flight);}
    const owned=flight;
    const eligible=(sub:Subscriber)=>Date.now()<sub.deadline&&currentContext(sub.context);
    const notify=(sub:Subscriber)=>{if(sub.notified||!eligible(sub))return;sub.notified=true;try{sub.context.onDispatch?.();}catch{/* A presentation observer cannot change read authority. */}};
    const result=new Promise<ResearchLookupResult>(settle=>{
      const sub:Subscriber={context,deadline,settle,joined,notified:false,dispose:()=>{}};
      const retire=()=>{if(!owned.subscribers.delete(sub))return;sub.dispose();settle(terminal('cancelled','The lookup subscriber is no longer current.',owned,joined));if(!owned.subscribers.size)owned.controller.abort();};
      const timer=setInterval(()=>{if(!eligible(sub))retire();},25);
      sub.dispose=()=>{clearInterval(timer);context.signal.removeEventListener('abort',retire);};
      owned.subscribers.add(sub);context.signal.addEventListener('abort',retire,{once:true});
      if(!eligible(sub))retire();else if(owned.startedAt)notify(sub);
    });
    if(!joined){
      const sharedContext:ResearchLookupContext={signal:owned.controller.signal,current:()=>[...owned.subscribers].some(eligible),onDispatch:()=>{owned.startedAt=new Date().toISOString();for(const sub of owned.subscribers)notify(sub);},...(context.previous?{previous:context.previous}:{})};
      const remove=()=>{if(this.flights.get(request.scopeKey)===owned)this.flights.delete(request.scopeKey);};
      void this.perform(logical,grant,sharedContext,owned.id).then(value=>{
        remove();
        for(const sub of owned.subscribers){sub.dispose();sub.settle(eligible(sub)?{...structuredClone(value),receipt:{...value.receipt,...(sub.joined?{coalesced:true}:{})}}:terminal('cancelled','The lookup subscriber is no longer current.',owned,sub.joined));}
        owned.subscribers.clear();
      },()=>{remove();for(const sub of owned.subscribers){sub.dispose();sub.settle(terminal('unavailable','The bounded source read failed.',owned,sub.joined));}owned.subscribers.clear();});
    }
    return result;
  }
  private async perform(request:ResearchLookupRequest,grant:ResearchGrant,context:ResearchLookupContext,lookupId:string):Promise<ResearchLookupResult>{
    let reads=0,bytes=0,startedAt:string|null=null;
    const finish=(outcome:ResearchReceipt['outcome'],reason:string,passages:ResearchPassage[]=[],sectionCoverage:ResearchSectionCoverage[]=[],gaps:string[]=[]):ResearchLookupResult=>({receipt:{lookupId,outcome,startedAt,finishedAt:new Date().toISOString(),reads,bytes,provider:'mediawiki',reason},passages,gaps:[reason,...gaps],sectionCoverage,coverage:{requested:request.interval??null,complete:false,checkedThrough:null,sourceRevisions:[...new Set(passages.map(p=>p.sourceRevisionId))]}});
    const current=()=>currentContext(context);
    const matches=this.catalog.filter(t=>t.topicRef===request.topicRef&&t.edition===request.edition&&t.publicTerms===request.publicTerms);
    const topic=matches[0];
    const interval=request.interval;
    const bounds={reads:cap(grant.bounds?.reads,4),bytes:cap(grant.bounds?.bytes,512*1024),readMs:cap(grant.bounds?.readMs,4000),totalMs:cap(grant.bounds?.totalMs,8000),passageBytes:cap(grant.bounds?.passageBytes,24*1024)};
    if(!current())return finish('cancelled','The lookup is no longer current.');
    if(grant.mode!=='approvedTopics'||request.purpose!=='answer'||request.scopeKey!==grant.scopeKey||!request.scopeKey||request.policyRevision!==grant.policyRevision||!grant.policyRevision||!grant.approvedTopics.includes(request.topicRef)||!grant.allowedOrigins.includes(origin)||!grant.rights.policyRef||grant.rights.licenseUrl!=='https://creativecommons.org/licenses/by-sa/4.0/'||grant.rights.use!=='passages'||!['none','references','passages'].includes(grant.rights.retain)||!Object.values(bounds).every(Boolean)||!['premise','full'].includes(request.spoilerBoundary))return finish('denied','Public passage lookup is not authorized.');
    if(matches.length!==1||!topic||interval&&(!topic.jurisdiction||interval.jurisdiction!==topic.jurisdiction||!validDate(interval.from)||!validDate(interval.through)||Date.parse(interval.from)>=Date.parse(interval.through)))return finish('denied','The approved public edition or jurisdiction is unresolved.');
    const sections=topic.sections.filter(s=>request.spoilerBoundary==='full'||s.spoilerClass==='premise');
    if(!sections.length)return finish('denied','No approved section within the spoiler boundary.');
    if(!validAgent(this.userAgent))return finish('denied','No approved public client identity is configured for the source.');
    const ttl=Math.min(bounds.totalMs,bounds.readMs,request.deadlineAt?Date.parse(request.deadlineAt)-Date.now():Infinity);
    if(!Number.isFinite(ttl)||ttl<=0)return finish('unavailable','The lookup deadline has expired.');
    // Exact configured corpus access; MediaWiki canonicalization/redirects are not followed.
    const url=new URL('/w/api.php',origin);
    url.search=new URLSearchParams({action:'query',prop:'revisions',titles:topic.pageTitle,rvprop:'ids|timestamp|content',rvslots:'main',rvlimit:'1',format:'json',formatversion:'2'}).toString();
    // Bind conditional reads to the identical representation, scope, policy and approved extraction.
    // Extraction authority is part of representation identity. Never revalidate a cached passage produced under the older permissive premise nesting rule.
    const representationKey=hash(JSON.stringify([MEDIAWIKI_EXTRACTOR_REVISION,url.href,request.scopeKey,grant.policyRevision,grant.rights,request.edition,request.interval??null,request.spoilerBoundary,topic.sections,...(interval?['temporal-headings-v1']:[])]));
    const previous=context.previous?structuredClone(context.previous):undefined;
    const headers:Record<string,string>={'accept':'application/json','user-agent':this.userAgent!};
    let conditional=false;
    if(grant.rights.retain==='passages'&&previous?.validator.representationKey===representationKey&&previous.passages.length>0&&previous.passages.length<=sections.length&&previous.passages.reduce((sum,p)=>sum+Buffer.byteLength(p.text),0)<=bounds.passageBytes&&previous.passages.every(p=>p.sourceRevisionId===previous.validator.sourceRevisionId&&p.title===topic.pageTitle&&p.edition===request.edition&&p.language==='en'&&p.sourceFamily==='wikipedia-en'&&p.digest===hash(p.text)&&JSON.stringify(p.rights)===JSON.stringify(grant.rights)&&sections.some(s=>s.heading===p.locator&&s.spoilerClass===p.spoilerClass))){
      if(validETag(previous.validator.etag)){headers['if-none-match']=previous.validator.etag;conditional=true;}
      else if(validLastModified(previous.validator.lastModified)){headers['if-modified-since']=previous.validator.lastModified;conditional=true;}
    }
    const controller=new AbortController(),signal=AbortSignal.any([controller.signal,context.signal]);
    const timer=setTimeout(()=>controller.abort(),ttl);
    const fence=setInterval(()=>{if(!current())controller.abort();},25);
    let release=()=>{};
    try {
      const abort=new Promise<never>((_,reject)=>{const stop=()=>reject(new Error('cancelled'));signal.addEventListener('abort',stop,{once:true});release=()=>signal.removeEventListener('abort',stop);if(signal.aborted)stop();});
      if(!current()||signal.aborted)return finish('cancelled','The lookup is no longer current.');
      reads++;startedAt=new Date().toISOString();
      const transport=this.read(url,{method:'GET',redirect:'manual',credentials:'omit',referrerPolicy:'no-referrer',headers,signal});
      // A noncooperative fixture can settle after cancellation. Dispose its body too.
      void transport.then(response=>{if(signal.aborted)void response.body?.cancel().catch(()=>{});},()=>{});
      context.onDispatch?.();
      const result=await Promise.race([transport,abort]);
      if(!current()||signal.aborted){void result.body?.cancel();return finish('cancelled','The lookup is no longer current.');}
      if(result.status===304&&conditional&&previous&&!result.redirected&&(!result.url||result.url===url.href)){
        void result.body?.cancel();
        return {...finish('partial','The admitted representation is unchanged; no additional date or answer coverage is established.',[...previous.passages],[...previous.sectionCoverage??[]],[...previous.gaps??['Previous extraction gaps were not retained; only the supplied passages were revalidated.']]),validator:previous.validator};
      }
      if(result.status!==200||result.redirected||result.url&&result.url!==url.href||!result.headers.get('content-type')?.startsWith('application/json')||Number(result.headers.get('content-length'))>bounds.bytes||!result.body){void result.body?.cancel();return finish('unavailable','The source did not return an admitted bounded document.');}
      const reader=result.body.getReader(),chunks:Uint8Array[]=[];
      try {while(true){const chunk=await Promise.race([reader.read(),abort]);if(chunk.done)break;bytes+=chunk.value.byteLength;if(bytes>bounds.bytes)throw new Error('oversize');chunks.push(chunk.value);if(!current())throw new Error('cancelled');}}
      finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
      const payload:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
      const page=revisionPage(payload,topic.pageTitle);
      if(!page)return finish('unavailable','No exact admitted page and revision was returned.');
      const retrievedAt=new Date().toISOString(),sourceId=`mediawiki:en:${page.pageId}`,sourceRevisionId=`${sourceId}:${page.revisionId}`;
      const canonicalUrl=`${origin}/wiki/${encodeURIComponent(topic.pageTitle.replaceAll(' ','_'))}`,revisionUrl=`${origin}/w/index.php?oldid=${page.revisionId}`;
      const passages:ResearchPassage[]=[],sectionCoverage:ResearchSectionCoverage[]=[],gaps:string[]=[];let remaining=bounds.passageBytes;
      for(const section of sections){const extracted=extractSection(page.content,section,topic.sections,remaining,!!interval);const {text,coverage}=extracted;sectionCoverage.push(coverage);if(coverage.status!=='included'||coverage.omittedMarkup||coverage.excludedHeadings)gaps.push(sectionGap(coverage));if(!text)continue;remaining-=Buffer.byteLength(text);
        passages.push({sourceId,sourceRevisionId,sourceFamily:'wikipedia-en',title:topic.pageTitle,canonicalUrl,revisionUrl,locator:section.heading,edition:topic.edition,language:'en',retrievedAt,updatedAt:page.updatedAt,rights:grant.rights,text,digest:hash(text),attribution:`Wikipedia contributors, ${topic.pageTitle} (CC BY-SA 4.0; excerpt cleaned of wiki markup)`,spoilerClass:section.spoilerClass});}
      if(!current()||signal.aborted)return finish('cancelled','The lookup is no longer current.');
      const answer=finish(passages.length?'partial':'unavailable',interval?'This encyclopedia revision does not establish dated interval coverage.':passages.length?'Attributed passages only; answer facets and completeness require checking.':'No approved bounded passages were available.',passages,sectionCoverage,gaps);
      const etag=result.headers.get('etag'),lastModified=result.headers.get('last-modified');
      if(passages.length&&grant.rights.retain==='passages'&&(validETag(etag)||validLastModified(lastModified)))answer.validator={representationKey,sourceRevisionId,...(validETag(etag)?{etag}:{}),...(validLastModified(lastModified)?{lastModified}:{})};
      return answer;
    }catch{return finish(current()?'unavailable':'cancelled',current()?'The bounded source read failed or expired.':'The lookup is no longer current.');}
    finally{release();clearTimeout(timer);clearInterval(fence);controller.abort();}
  }
}

function record(value:unknown):Record<string,unknown>|undefined{return value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:undefined;}
function revisionPage(value:unknown,title:string){
  const root=record(value),query=record(root?.query),pages=query?.pages;
  // rvlimit=1 returns a continuation for older revisions; do not follow it.
  if(root?.error||!Array.isArray(pages)||pages.length!==1)return;
  const page=record(pages[0]),revisions=page?.revisions;
  if(page?.missing||page?.title!==title||!Number.isSafeInteger(page.pageid)||Number(page.pageid)<=0||!Array.isArray(revisions)||revisions.length!==1)return;
  const rev=record(revisions[0]),main=record(record(rev?.slots)?.main);
  if(!rev||!Number.isSafeInteger(rev.revid)||Number(rev.revid)<=0||typeof rev.timestamp!=='string'||!validDate(rev.timestamp)||typeof main?.content!=='string'||(main.contentmodel!==undefined&&main.contentmodel!=='wikitext')||/^\s*#redirect\b/iu.test(main.content))return;
  return {pageId:Number(page.pageid),revisionId:Number(rev.revid),updatedAt:rev.timestamp,content:main.content};
}

/** Only exact operator-classified headings; markup is untrusted evidence, never executable. */
function sectionGap(c:ResearchSectionCoverage):string {
  return `Section ${c.heading}: ${c.status} (${c.matchingHeadings} matching headings); kept ${c.keptParagraphs} paragraphs, omitted ${c.omittedParagraphs} paragraphs (${c.overBudgetParagraphs} over byte budget), cleaned or rejected ${c.omittedMarkup} markup units, processed ${c.nestedHeadings} nested headings, excluded ${c.excludedHeadings} headings (${c.excludedBySpoiler} withheld by premise-only classification; others separately classified).${c.status==='blocked'?' Section moved within a subtree not approved for premise disclosure.':''}`;
}
function extractSection(content:string,section:ResearchTopic['sections'][number],classified:ResearchTopic['sections'],budget:number,preserveTemporalHeadings=false):{text:string;coverage:ResearchSectionCoverage} {
  const heading=section.heading,premise=section.spoilerClass==='premise',classes=new Map(classified.map(s=>[s.heading,s.spoilerClass]));
  const coverage:ResearchSectionCoverage={heading,status:'missing',matchingHeadings:0,nestedHeadings:0,excludedHeadings:0,excludedBySpoiler:0,keptParagraphs:0,omittedParagraphs:0,omittedMarkup:0,overBudgetParagraphs:0};
  const headingPattern=/^[ \t]*(=+)[ \t]*(.*?)[ \t]*\1[ \t]*$/u;
  const lines=content.split(/\r?\n/u), headings=lines.flatMap((line,index)=>{const m=headingPattern.exec(line);return m?[{index,level:m[1]!.length,title:m[2]!}]:[];});
  const matches=headings.filter(h=>h.title===heading);coverage.matchingHeadings=matches.length;if(matches.length!==1){coverage.status=matches.length?'duplicate':'missing';return {text:'',coverage};}
  const match=matches[0]!,selected:string[]=[];let excludedLevel=0,spoilerExcluded=false;
  // An explicitly classified child must not bypass a premise ancestor's forbidden intermediate subtree if headings are moved by a source edit.
  if(premise){const ancestors:typeof headings=[];for(const h of headings){while(ancestors.length&&ancestors.at(-1)!.level>=h.level)ancestors.pop();if(h===match)break;ancestors.push(h);}const parent=ancestors.findIndex(h=>classes.get(h.title)==='premise');if(parent>=0&&ancestors.slice(parent+1).some(h=>classes.get(h.title)!=='premise')){coverage.status='blocked';return {text:'',coverage};}}
  for(let i=match.index+1;i<lines.length;i++){
    const line=lines[i]!;const m=headingPattern.exec(line);
    if(m){const level=m[1]!.length;if(level<=match.level)break;coverage.nestedHeadings++;if(excludedLevel&&level<=excludedLevel){excludedLevel=0;spoilerExcluded=false;}const nestedClass=classes.get(m[2]!);if(!excludedLevel&&(premise||nestedClass)){excludedLevel=level;spoilerExcluded=premise&&nestedClass!=='premise';}if(excludedLevel){coverage.excludedHeadings++;if(spoilerExcluded)coverage.excludedBySpoiler++;}selected.push('');if(preserveTemporalHeadings&&!excludedLevel){if(/^[\p{L}\p{N} ,.:()&/\u2013\u2014-]{1,100}$/u.test(m[2]!))selected.push(line,'');else{excludedLevel=level;coverage.excludedHeadings++;coverage.omittedMarkup++;coverage.omittedParagraphs++;}}continue;}
    if(!excludedLevel)selected.push(line);
  }
  // Only discard editorial nonprose constructs known to this extractor. An unfamiliar template or markup makes the whole paragraph ineligible, and is reported.
  const source=selected.join('\n');let trimmed=source.replace(/<!--[^]*?-->|<ref\b[^>]*\/>|<ref\b[^>]*>[^]*?<\/ref>|\{\{(?:efn|citation needed|cn)(?:\|[^{}]*?)?\}\}/giu,()=>{coverage.omittedMarkup++;return '';});
  trimmed=trimmed.replace(/\[\[([^\]|]+)(?:\|([^\]|]+))?\]\]/gu,(match,target:string,label:string|undefined)=>target.includes(':')?match:label??target).replace(/'{2,5}/gu,'');
  // Omit only explicit performer credits attached to a proper name. This is
  // a checked extraction projection, not a model rewrite. Ambiguous
  // parenthetical names, dates and in-story post-credits scenes remain.
  trimmed=trimmed.replace(/(\b\p{Lu}[\p{L}\p{M}'\u2019.-]*(?: \p{Lu}[\p{L}\p{M}'\u2019.-]*)*) \((?:voiced|portrayed|played|performed) by \p{Lu}[\p{L}\p{M}'\u2019.-]*(?: \p{Lu}[\p{L}\p{M}'\u2019.-]*){0,5}\)/gu,(_match,name:string)=>{coverage.omittedMarkup++;return name;});
  const kept:string[]=[];let size=0,exhausted=false;
  for(const raw of trimmed.split(/\n[ \t]*\n+/u)){
    const paragraph=raw.trim();if(!paragraph)continue;
    if(/[{}<>\[\]]/u.test(paragraph)||/^[ \t]*[*#;:|!]/mu.test(paragraph)){coverage.omittedParagraphs++;coverage.omittedMarkup++;continue;}
    const next=Buffer.byteLength(paragraph)+(kept.length?2:0);
    if(exhausted||size+next>budget){exhausted=true;coverage.omittedParagraphs++;coverage.overBudgetParagraphs++;continue;}
    kept.push(paragraph);size+=next;coverage.keptParagraphs++;
  }
  coverage.status=kept.length?(coverage.omittedParagraphs||coverage.excludedHeadings?'partial':'included'):coverage.overBudgetParagraphs?'overBudget':'empty';
  return {text:kept.join('\n\n'),coverage};
}
