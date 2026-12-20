import {readResourceBody} from '/control/presentation-transfer.js';
import {admitUnifiedDesktopProducer} from '/daily/owners/unified-desktop-contracts.js';
import {normalizeShellPreferences,shellPreferenceScope} from '/daily/owners/shell.js';

const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
export function createOwnerAuthenticationRequest({api,nativeRequest}){
 return (path,body,protectedOperation=false,options={})=>{
  if(/^\/api\/(admin|runtime|authority)\//.test(path)||/^\/api\/auth\/v1\/(accounts|permissions|proposals|system-administrators|administration-audit|audit)(?:\/|\?|$)/.test(path))return api(path,{...options,method:body===undefined?'GET':'POST',...(body===undefined?{}:{body:JSON.stringify(body)})});
  return nativeRequest(path,body,protectedOperation,options);
 };
}
export function resetWorkspaceEditableControls(root){
 for(const node of root.querySelectorAll('input,textarea')){
  if(node.id==='shell-theme')continue;
  if(['checkbox','radio'].includes(node.type)){node.checked=false;continue;}
  if(['button','submit','reset','range','hidden'].includes(node.type))continue;
  node.value='';
 }
}
export function createWorkspacePresentationBookmarks(){
 const bookmarks=new Map();
 const key=envelope=>{const context=envelope?.context;return context?JSON.stringify([context.actorId,context.authenticatedSessionId,context.effectiveUserId]):null;};
 return {capture(envelope,{destination,region,values,preferenceScope}={}){const identity=key(envelope);if(!identity||typeof destination!=='string')return;const admitted=shellPreferenceScope(preferenceScope);bookmarks.set(identity,{destination,region:region==='activity'?'activity':'conversation',...(values&&admitted?{values:normalizeShellPreferences(values),preferenceScope:admitted}:{})});},read(envelope){const value=bookmarks.get(key(envelope));return value?structuredClone(value):null;}};
}
export function installAccountContextRecovery({anchor,controller,authenticated,document:doc=document}){
 const button=doc.createElement('button');button.type='button';button.textContent='Sign out to recover account access';anchor.append(button);
 const unsubscribe=controller.subscribe(state=>{button.hidden=!authenticated()||state.phase==='ready';button.disabled=!authenticated();});
 // The established real-account owner performs logout and secret cleanup.
 button.onclick=()=>doc.getElementById('auth-sign-out')?.click();
 return {button,dispose(){unsubscribe();button.remove();}};
}
const changed=()=>Object.assign(new Error('User context changed. The previous result was discarded; review the current workspace.'),{status:409,code:'scopeChanged'});
const withheldMutation=(owner,path,options)=>{
  let request;try{request=JSON.parse(options.body??'{}');}catch{/* An opaque body supplies no operation identity. */}
  const operationId=request?.request?.operationId??request?.operationId??request?.idempotencyKey;
  return Object.assign(new Error('The original user-context operation was sent, but its outcome is unconfirmed here. Reconcile it in its original scope; do not retry it as another user.'),{code:'outcomeUnknown',dispatched:true,retryable:false,originalScope:{actorId:owner.actorId,effectiveUserId:owner.effectiveUserId,sessionId:owner.sessionId,generation:owner.generation},resource:path,...(uuid(operationId)?{operationId}:{})});
};

// A selector and an account label cannot authorize a workspace. Consume the
// existing producing owner's exact context, alongside its opaque current ref.
export function workspaceContextBinding(envelope,session) {
  const context=envelope?.context;
  if(!session||!admitUnifiedDesktopProducer('effective-subject',envelope?.producerPin)||!context||
    Object.keys(context).sort().join(',')!==['schemaVersion','actorId','effectiveUserId','authenticatedSessionId','installationId','authorityRevision','generation','issuedAt'].sort().join(',')||
    context.schemaVersion!=='1.0.0'||!['actorId','effectiveUserId','authenticatedSessionId','installationId'].every(key=>uuid(context[key]))||
    !uuid(envelope.contextRef)||context.actorId!==session.principalId||context.authenticatedSessionId!==session.sessionId||
    !Number.isSafeInteger(context.generation)||context.generation<0||!Number.isSafeInteger(context.authorityRevision)||context.authorityRevision<0||
    typeof context.issuedAt!=='string'||!context.issuedAt.endsWith('Z')||!Number.isFinite(Date.parse(context.issuedAt)))return null;
  return {actorId:context.actorId,effectiveUserId:context.effectiveUserId,sessionId:context.authenticatedSessionId,installationId:context.installationId,authorityRevision:context.authorityRevision,generation:context.generation,contextRef:envelope.contextRef};
}

// Every existing owner uses one transport fence. It neither selects a target
// nor retries mutations; unknown outcomes stay with the original owner.
export function createContextBoundApi({authentication,context,contextRequired=()=>true,fetch:send=globalThis.fetch,onExpired=()=>{},onScopeRejected=()=>{}}) {
  const binding=()=>{
    const auth=authentication();
    if(auth?.mode==='fixture')return {fixture:true};
    const admitted=workspaceContextBinding(context(),auth?.session);
    if(admitted)return admitted;
    if(contextRequired()||!auth?.session)return null;
    return {actorId:auth.session.principalId,effectiveUserId:auth.session.principalId,sessionId:auth.session.sessionId,generation:0,contextRef:null};
  };
  const key=()=>JSON.stringify(binding());
  return async(path,options={})=>{
    const owner=binding();if(!owner)throw changed();
    const ticket=JSON.stringify(owner);
    await authentication()?.ready;
    if(ticket!==key())throw changed();
    const auth=authentication(),mutation=!['GET','HEAD'].includes((options.method??'GET').toUpperCase());
    const withheld=()=>mutation?withheldMutation(owner,path,options):changed();
    const headers={'content-type':'application/json',...(options.headers??{})};
    if(owner.fixture){headers['x-lifestream-fixture-session']='control-ui';headers['x-lifestream-fixture-principal']='human';}
    else {headers['x-lifestream-csrf']=auth.session.csrfToken;delete headers['x-lifestream-fixture-session'];delete headers['x-lifestream-fixture-principal'];}
    delete headers['x-lifestream-user-context'];if(owner.contextRef)headers['x-lifestream-user-context']=owner.contextRef;
    let response,body,decodingJSON=false;
    const {responseType='json',resourceProgress,...transportOptions}=options;
    try {response=await send(path,{...transportOptions,credentials:'same-origin',headers});decodingJSON=!(response.ok&&['response','arrayBuffer','blob'].includes(responseType));body=response.ok&&responseType==='response'?response:response.ok&&responseType==='arrayBuffer'?resourceProgress?await readResourceBody(response,resourceProgress,transportOptions.signal,()=>ticket===key()):await response.arrayBuffer():response.ok&&responseType==='blob'?await response.blob():await response.json();}
    catch(error){if(ticket!==key())throw withheld();throw Object.assign(error,{dispatched:true,retryable:false,...(decodingJSON?{bodyDecodeCode:'responseJsonInvalid',...(Number.isInteger(response?.status)&&response.status>=100&&response.status<=599?{status:response.status}:{})}:{})});}
    if(ticket!==key())throw withheld();
    if(!response.ok){
      const code=body.error?.code??body.code;
      const message=code==='daily_private_scope_required'?'Your private conversation is protected. Review your session settings to continue.':code==='daily_private_audience_required'?'Unlock your private session to continue.':body.error?.message||body.message||'The request could not be completed.';
      const error=Object.assign(new Error(message),{status:response.status,code,dispatched:true});
      if(response.status===401&&error.code!=='administration_freshness_required')onExpired(error);
      else if(['scopeChanged','effective_context_changed','effective_context_required','impersonation_revoked'].includes(error.code))onScopeRejected(error);
      throw error;
    }
    return body;
  };
}
