import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {validateCapabilitySchema,boundedJson} from '@lifestream/runtime/capabilities/schema-validation';
import type {PwceIncident,PwceIncidentIdentity,PwceIncidentOptions} from './incidents.ts';
import {EXPECTED_PWCE_INCIDENT_BUNDLE as incident} from './incident-bundle.ts';
import {EXPECTED_PWCE_REVIEW_BUNDLE as profile,PWCE_REVIEW_REQUEST_SCHEMA,PWCE_REVIEW_RESPONSE_SCHEMA} from './incident-review-bundle.ts';
import {PwceCallScope,PwceTransportError,boundedFetch,readJsonObject,checkStatus} from './transport.ts';

type OpenReview = {
  revision:string;
  identity:PwceIncidentIdentity;
  request:Record<string,unknown>;
  media:Map<string,string>;
  mediaAllowed?:boolean;
  until:number;
  wallUntil:number;
  checked:number;
  expiry?:NodeJS.Timeout;
};
function invalid():never {
  throw new PwceTransportError('incident_review_expired','Refresh the current incident review.');
}
const remaining=(view:OpenReview)=>Math.floor(Math.min(view.until-performance.now(),view.wallUntil-Date.now()));

/** Short-lived server-only references. Never persist the records, media,
 * session, approval or authority. Each use must reach the original producer. */
export class IncidentReviewSessions {
  readonly #views=new Map<string,OpenReview>();
  readonly #options:PwceIncidentOptions;
  constructor(options:PwceIncidentOptions){this.#options={...options};}

  #retire(view:OpenReview){
    clearTimeout(view.expiry);
    this.#views.delete(view.revision);
  }
  close(){for(const view of this.#views.values())this.#retire(view);}

  async #negotiate(scope:PwceCallScope){
    const {token,baseUrl,fetchImpl=fetch}=this.#options;
    const response=await boundedFetch(fetchImpl,baseUrl+profile.routes.bundle,
      {headers:{authorization:'Bearer '+token}},scope);
    const pin=await readJsonObject(response,scope);
    checkStatus(response,pin);
    if(profile.requires.bundleDigest!==incident.bundleDigest||!isDeepStrictEqual(pin,profile))invalid();
  }

  #lookup(revision:string,identity:PwceIncidentIdentity,current:()=>boolean){
    const view=this.#views.get(revision);
    if(!view||!isDeepStrictEqual(view.identity,identity))invalid();
    if(remaining(view)<1||!current()){this.#retire(view);invalid();}
    return view;
  }
  async #verify(view:OpenReview,current:()=>boolean,scope:PwceCallScope){
    const started=performance.now(),wall=Date.now();
    const {token,baseUrl,fetchImpl=fetch}=this.#options;
    const request={...view.request,deadline:new Date(wall+5000).toISOString()};
    if(!boundedJson(request,profile.maximumRequestBytes)||
        !await validateCapabilitySchema(PWCE_REVIEW_REQUEST_SCHEMA,request,scope.signal,false,65536))invalid();
    this.#lookup(view.revision,view.identity,current);
    scope.check();
    const response=await boundedFetch(fetchImpl,baseUrl+profile.routes.current,{
      method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token,
        'x-pwce-review-contract':profile.bundleDigest},body:JSON.stringify(request)
    },scope);
    const value=await readJsonObject(response,scope);
    checkStatus(response,value);
    if(!boundedJson(value,profile.maximumResponseBytes)||
        !await validateCapabilitySchema(PWCE_REVIEW_RESPONSE_SCHEMA,value,scope.signal,false,65536)||
        value.metadataDigest!==view.request.metadataDigest||typeof value.validForMs!=='number'||
        value.validForMs>profile.maximumReviewMs||typeof value.mediaAllowed!=='boolean'||
        (view.mediaAllowed!==undefined&&view.mediaAllowed!==value.mediaAllowed))invalid();
    scope.check();
    this.#lookup(view.revision,view.identity,current);
    if(started>=view.checked){
      view.until=started+value.validForMs;
      view.wallUntil=wall+value.validForMs;
      view.checked=started;
      view.mediaAllowed=value.mediaAllowed;
      clearTimeout(view.expiry);
      view.expiry=setTimeout(()=>this.#retire(view),Math.max(1,remaining(view)));
      view.expiry.unref();
    }
    const validForMs=remaining(view);
    if(validForMs<1)invalid();
    return {current:true as const,validForMs};
  }
  async open(request:Record<string,unknown>,items:PwceIncident[],current:()=>boolean,scope:PwceCallScope){
    if(!current()||items.length>20)invalid();
    await this.#negotiate(scope);
    for(const view of this.#views.values())if(remaining(view)<1)this.#retire(view);
    if(this.#views.size>=32||!current())invalid();
    const {assistantRef,endpointRef,participantRefs,audienceRef}=request;
    const identity=structuredClone({assistantRef,endpointRef,participantRefs,audienceRef}) as PwceIncidentIdentity;
    const media=new Map<string,string>();
    for(const item of items)if(item.media&&item.state==='ready')media.set(item.evidenceRef,item.media.sha256);
    const view:OpenReview={revision:randomUUID(),identity,media,
      request:{...structuredClone(request),operation:'incident.review.current',
        metadataDigest:createHash('sha256').update(JSON.stringify(items)).digest('hex')},
      checked:0,until:performance.now()+profile.maximumReviewMs,wallUntil:Date.now()+profile.maximumReviewMs};
    this.#views.set(view.revision,view);
    try{
      const {validForMs}=await this.#verify(view,current,scope);
      return {revision:view.revision,mediaAllowed:view.mediaAllowed===true,validForMs};
    }catch(error){this.#retire(view);throw error;}
  }

  async check(revision:string,identity:PwceIncidentIdentity,current:()=>boolean,signal?:AbortSignal){
    const view=this.#lookup(revision,identity,current);
    const scope=new PwceCallScope(Math.max(1,remaining(view)),signal);
    try{return await this.#verify(view,current,scope);}
    catch(error){this.#retire(view);throw error;}
    finally{scope.close();}
  }

  async media<T extends {bytes:Buffer}>(revision:string,evidenceRef:string,identity:PwceIncidentIdentity,
    current:()=>boolean,signal:AbortSignal|undefined,
    read:(request:Record<string,unknown>,scope:PwceCallScope,guard:()=>boolean)=>Promise<T>){
    const view=this.#lookup(revision,identity,current),digest=view.media.get(evidenceRef);
    if(!digest||!view.mediaAllowed)invalid();
    const scope=new PwceCallScope(10000,signal);
    let result:T|undefined;
    try{
      await this.#verify(view,current,scope);
      const {metadataDigest:_,...base}=view.request;
      const guard=()=>this.#lookup(revision,view.identity,current)===view;
      result=await read({...base,deadline:new Date(Date.now()+9000).toISOString()},scope,guard);
      if(!guard()||createHash('sha256').update(result.bytes).digest('hex')!==digest)invalid();
      await this.#verify(view,current,scope);
      return result;
    }catch(error){result?.bytes.fill(0);this.#retire(view);throw error;}
    finally{scope.close();}
  }
}
