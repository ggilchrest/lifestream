import type {IncomingMessage,ServerResponse} from 'node:http';
import {randomUUID} from 'node:crypto';
import {AuthenticationError,type LocalAuthentication,type LocalContext} from '../auth/local-auth.ts';
import {type VisualInputHost,VisualInputRequestError,VisualUploadError,parseVisualCapabilities,parseVisualCamera,parseVisualBatch,type VisualActor} from './visual-input.ts';
import {readVisualMultipart,VisualMultipartError} from './visual-multipart.ts';
import {VisualAdmissionError} from '@lifestream/runtime/perception/admission';
import {validateVisualInput,visualInputWireProfile,visualInputSchemaVersion,type VisualSubjectRequest} from '@lifestream/contracts/visual-input';
type Json=Record<string,unknown>;
type VisionRoutePorts={
  visualInput:VisualInputHost;
  localAuth:LocalAuthentication|undefined;
  sessionEnded:(id:string)=>boolean;
  context:()=>LocalContext|undefined;
  runtimeAuthorized:(id:string)=>boolean;
  personalEndpoint:(id:string)=>boolean;
  audiencePermits:(context:LocalContext)=>boolean;
  ready:()=>boolean;
  validUuid:(value:unknown)=>value is string;
  json:(response:ServerResponse,status:number,body:Json)=>void;
};
const readVisualJson = async (request: IncomingMessage): Promise<unknown> => {
  if (!/^application\/json(?:;\s*charset=utf-8)?$/iu.test(String(request.headers['content-type'] ?? '')) || request.headers['content-encoding']) throw new AuthenticationError(415,'visual_content_type_unsupported');
  const length=Number(request.headers['content-length']);
  if (request.headers['content-length'] !== undefined && (!Number.isSafeInteger(length) || length < 0 || length > 1_048_576)) throw new AuthenticationError(413,'visual_body_too_large');
  const chunks:Buffer[]=[];let size=0;
  for await (const chunk of request) {const bytes=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);size+=bytes.length;if(size>1_048_576)throw new AuthenticationError(413,'visual_body_too_large');chunks.push(bytes);}
  if (!size) throw new VisualInputRequestError();
  try{return JSON.parse(Buffer.concat(chunks,size).toString('utf8')) as unknown;}catch{throw new VisualInputRequestError();}
};
const visualAdmissionStatus = (reason:VisualAdmissionError['reason']):number => reason==='permission_denied'?403:reason==='stale_revision'||reason==='stale_lease'||reason==='scope_changed'?409:reason==='frame_oversize'?413:reason==='rate_limited'?429:reason==='deadline'?504:reason==='unconfigured'||reason==='source_unavailable'||reason==='provider_unavailable'||reason==='foreground_priority'||reason==='lease_conflict'?503:422;

/** Authenticated binary sidecar. Keep its leases and bounded upload lifecycle
 * separate from the frozen ordinary text and audio endpoint contract. */
export async function handleVisualInput(request:IncomingMessage,response:ServerResponse,path:string,method:string,ports:VisionRoutePorts):Promise<void>{
    const {json,validUuid}=ports;
    const match=/^\/api\/runtime\/vision\/v1\/sessions\/([^/]+)\/(capabilities|browser-source|subject|camera|batches)$/u.exec(path);
    if(!match||!validUuid(match[1]))throw new AuthenticationError(404,'visual_route_not_found');
    const sessionId=match[1],operation=match[2];
    if(method!==(operation==='camera'?'PUT':'POST'))throw new AuthenticationError(405,'visual_method_not_allowed');
    if(request.url?.includes('?'))throw new AuthenticationError(422,'visual_query_unsupported');
    if(!ports.localAuth)throw new AuthenticationError(401,'authentication_required');
    const context=ports.context();
    if(!context)throw new AuthenticationError(401,'authentication_required');
    if(context.sessionId!==sessionId)throw new AuthenticationError(403,'visual_session_scope_denied');
    ports.localAuth.csrf(context,String(request.headers['x-lifestream-csrf']??''),false);
    const actorFor=(assistantId:string,stop=false):VisualActor=>{
      const fresh=ports.context();
      if(!fresh||fresh.sessionId!==sessionId||fresh.principalId!==context.principalId)throw new AuthenticationError(401,'authentication_required');
      ports.localAuth!.assertCurrent(fresh,false);
      const actor={principalId:fresh.principalId,sessionId,assistantId};
      if(!stop){
        const ref=request.headers['x-lifestream-user-context'];
        if(ref!==undefined)ports.localAuth!.bindContext(fresh,ref);
        if(ports.sessionEnded(sessionId))throw new AuthenticationError(409,'visual_session_ended');
        if(!ports.runtimeAuthorized(assistantId))throw new AuthenticationError(403,'assistant_scope_denied');
        if(!ports.personalEndpoint(sessionId)||(!ports.audiencePermits(fresh)&&!ports.visualInput.cameraAudienceConfigured(actor)))throw new AuthenticationError(403,'visual_audience_scope_denied');
      }
      return actor;
    };
    const sendVisual=(kind:'capabilitiesResponse'|'cameraResponse'|'batchResponse',payload:Json,actor:VisualActor,leaseId?:string|null)=>{
      const envelope={...payload,schemaVersion:visualInputSchemaVersion,wireProfile:visualInputWireProfile};
      if(!validateVisualInput(kind,envelope).valid){
        if(leaseId){try{ports.visualInput.camera(actor,{action:'stop',leaseId,expectedRevision:0,idempotencyKey:randomUUID()});}catch{/* Exact lease may already have ended. */}}
        return json(response,500,{code:'visual_response_invalid'});
      }
      return json(response,200,envelope);
    };
    try {
      if(operation==='subject'){
        const raw=await readVisualJson(request);
        if(!validateVisualInput('subjectRequest',raw).valid)throw new VisualInputRequestError();
        const input=raw as VisualSubjectRequest;
        const privateActor=()=>{
          const actor=actorFor(input.assistantId),fresh=ports.context();
          if(!fresh||!ports.ready()||!ports.audiencePermits(fresh))throw new AuthenticationError(403,'visual_audience_scope_denied');
          return actor;
        };
        const reply=ports.visualInput.subject(privateActor(),input);
        if(!validateVisualInput('subjectResponse',reply).valid)return json(response,500,{code:'visual_response_invalid'});
        privateActor();
        return json(response,reply.status==='unavailable'&&input.operation==='confirm'?409:200,reply);
      }
      if(operation==='browser-source'){
        const input=parseVisualCapabilities(await readVisualJson(request)),actor=actorFor(input.assistantId);
        const offer=ports.visualInput.browserOffer(actor,input.supportedVersions);
        const envelope={source:offer.source,capabilities:{...offer.capabilities,schemaVersion:visualInputSchemaVersion,wireProfile:visualInputWireProfile}};
        if(!validateVisualInput('browserOffer',envelope).valid)return json(response,500,{code:'visual_response_invalid'});
        actorFor(input.assistantId);
        return json(response,200,envelope);
      }
      if(operation==='capabilities'){
        const input=parseVisualCapabilities(await readVisualJson(request));
        const actor=actorFor(input.assistantId),capabilities=ports.visualInput.capabilities(actor,input.supportedVersions);
        return sendVisual('capabilitiesResponse',capabilities,actor,capabilities.camera.leaseId);
      }
      if(operation==='camera'){
        const input=parseVisualCamera(await readVisualJson(request));
        const actor=actorFor(input.assistantId,input.action==='stop');
        if(input.action!=='stop'&&!ports.ready())throw new AuthenticationError(503,'visual_runtime_unavailable');
        const camera=ports.visualInput.camera(actor,input);
        return sendVisual('cameraResponse',{camera},actor,camera.leaseId);
      }
      const upload=ports.visualInput.openUpload(sessionId);
      let admittedLease:{actor:VisualActor;leaseId:string}|undefined;
      const disconnected=()=>{
        if(response.writableEnded)return;
        upload.cancel();
        // A delayed disconnect must never stop a newer lease for this session.
        if(admittedLease){
          try{ports.visualInput.camera(admittedLease.actor,{action:'stop',leaseId:admittedLease.leaseId,expectedRevision:0,idempotencyKey:randomUUID()});}catch{/* Already withdrawn or replaced. */}
        }
      };
      request.once('aborted',disconnected);
      response.once('close',disconnected);
      try{
        const parsed=await readVisualMultipart(request,{...upload.limits,signal:upload.signal});
        try{
          const input=parseVisualBatch(parsed.metadata),actor=actorFor(input.assistantId);
          if(!ports.ready())throw new AuthenticationError(503,'visual_runtime_unavailable');
          if(parsed.parts.size!==input.frames.length||input.frames.some(frame=>parsed.parts.get(frame.frameId)?.mediaType!==frame.mediaType))throw new VisualInputRequestError();
          const bytes=new Map([...parsed.parts].map(([id,part])=>[id,part.bytes]));
          admittedLease={actor,leaseId:input.leaseId};
          if(response.destroyed||upload.signal.aborted){disconnected();return;}
          const receipt=await ports.visualInput.batch(actor,input,bytes,()=>{parsed.dispose();upload.release();});
          actorFor(input.assistantId);
          if(!response.destroyed)return sendVisual('batchResponse',receipt,actor,input.leaseId);
        }finally{parsed.dispose();}
      }finally{request.off('aborted',disconnected);response.off('close',disconnected);upload.release();}
    }catch(error){
      if(response.destroyed)return;
      if(error instanceof VisualInputRequestError)return json(response,error.status,{code:error.code});
      if(error instanceof VisualUploadError)return json(response,error.status,{code:error.code});
      if(error instanceof VisualMultipartError){
        if(!request.complete){response.setHeader('connection','close');response.once('finish',()=>request.destroy());}
        return json(response,error.status,{code:error.code});
      }
      if(error instanceof VisualAdmissionError)return json(response,visualAdmissionStatus(error.reason),{code:error.reason});
      throw error;
    }
}
