import {createHash} from 'node:crypto';
import type {IncomingMessage,ServerResponse} from 'node:http';
import type {Database} from '@lifestream/storage-sqlite';
import type {PwceIncidentClient} from '@lifestream/providers-pwce';
import {AuthenticationError,type LocalAuthentication,type LocalContext} from '../auth/local-auth.ts';
import {readSessionEndpoint} from './session-context.ts';

type IncidentHost={
  request:IncomingMessage;
  response:ServerResponse;
  client:PwceIncidentClient|undefined;
  auth:LocalAuthentication|undefined;
  actor:LocalContext|undefined;
  database:Database;
  audience:(owner:LocalContext)=>number|null;
  send:(response:ServerResponse,status:number,data:Record<string,unknown>)=>void;
};
const base='/api/runtime/v1/incidents';
const denied=()=>new AuthenticationError(403,'incident_review_private_scope_required');
const invalid=()=>new AuthenticationError(422,'incident_list_query_invalid');

export function isIncidentReview(path:string){
  return path===base||path===base+'/current'||path===base+'/media';
}

/** One active personal endpoint and the original installation owner are
 * required on every operation. The continuity check can only shorten the
 * viewer deadline. It never substitutes for producer media authorization. */
export async function incidentReviewRequest(host:IncidentHost){
  const {request,response,client,auth,actor,database,audience,send}=host;
  if(request.method!=='GET')throw new AuthenticationError(405,'incident_review_read_only');
  if(!auth||!actor)throw new AuthenticationError();
  if(!client)throw new AuthenticationError(503,'incident_review_not_configured');
  const owner=auth.bindContext(actor,request.headers['x-lifestream-user-context']);
  const {pathname,searchParams:params}=new URL(request.url!,'http://localhost');
  const media=pathname===base+'/media',check=pathname===base+'/current';
  const assistantId=params.get('assistantId'),reference=params.get('evidenceRef'),review=params.get('review');
  const ticket=request.headers['x-lifestream-incident-review'];
  if(!isIncidentReview(pathname)||!assistantId||
    [...params.keys()].some(k=>!['assistantId','evidenceRef','review'].includes(k)||params.getAll(k).length!==1)||
    (!media&&reference!==null)||(review!==null&&(review!=='current'||media||check))||
    (ticket!==undefined&&(!media&&!check||typeof ticket!=='string'||!/^[a-f0-9-]{36}$/.test(ticket)))||
    (check&&!ticket))throw invalid();
  if(media&&!reference)throw new AuthenticationError(422,'incident_reference_required');
  const session=readSessionEndpoint(database,owner.sessionId),endpoint=session.endpoint;
  if(!endpoint||endpoint.privacyClass!=='personal'||endpoint.health!=='healthy')throw denied();
  const revision=audience(owner),fingerprint=JSON.stringify(session);
  const controller=new AbortController(),close=()=>controller.abort();
  const current=()=>{
    try{
      return !controller.signal.aborted&&!response.destroyed&&revision!==null&&
        auth.effectiveUser(owner)===owner.principalId&&auth.canAdminister(owner,assistantId)&&
        Boolean(database.readGet('SELECT 1 FROM local_accounts WHERE principal_id=? AND owner=1 AND disabled=0',owner.principalId))&&
        revision===audience(owner)&&JSON.stringify(readSessionEndpoint(database,owner.sessionId))===fingerprint;
    }catch{return false;}
  };
  if(!current())throw denied();
  const identity={assistantRef:assistantId,endpointRef:endpoint.endpointId,participantRefs:[owner.principalId],
    audienceRef:'lifestream.private:'+createHash('sha256')
      .update(JSON.stringify([owner.sessionId,owner.contextRef,revision,fingerprint])).digest('hex')};
  response.once('close',close);
  try{
    if(media){
      const result=ticket
        ?await client.reviewMedia(ticket,reference!,identity,current,controller.signal)
        :await client.media(reference!,identity,current,controller.signal);
      if(!current()){result.bytes.fill(0);throw denied();}
      response.writeHead(200,{'content-type':result.mime,'content-length':result.bytes.length,
        'cache-control':'no-store','x-content-type-options':'nosniff'});
      response.end(result.bytes,()=>result.bytes.fill(0));
      return;
    }
    const value=check?await client.checkReview(ticket!,identity,current,controller.signal)
      :review?await client.openReview(identity,current,controller.signal)
        :await client.list(identity,current,controller.signal);
    if(!current())throw denied();
    return send(response,200,value);
  }catch(error){
    if(response.destroyed||response.writableEnded)return;
    if(error instanceof AuthenticationError)throw error;
    if(!current())throw denied();
    if(ticket)return send(response,409,{code:'incident_review_changed',message:'Refresh incidents to check current access.'});
    return send(response,503,{code:'incident_evidence_unavailable',message:'Incident evidence is unavailable. Check the source and refresh.'});
  }finally{response.removeListener('close',close);controller.abort();}
}
