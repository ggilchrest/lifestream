const uuid=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id);
const saved=new Map();
const stale=()=>Object.assign(Error('Settings access changed. Reopen this section.'),{stale:true});
const denied=error=>[401,403,423].includes(error?.status);
const definite=error=>error.status>=400&&error.status<500&&![408,425].includes(error.status);
function writeKind(path,options) {
 if((options.method??'GET')==='GET')return null;
 let data;
 try{data=JSON.parse(options.body);}catch{data=null;}
 if(data?.inspect===true||['inspect','preview','read','list','inspectJob','compare'].includes(data?.operation)||
    /\/(preview|search|export|inspect)$/.test(path))return null;
 if(path.startsWith('/api/auth/v1/')||path.startsWith('/api/authority/v1/'))return null;
 const tracked=/^\/api\/admin\/v1\/(?:assistants\/[a-f0-9-]{36}\/|people\/me(?:\/|$))/.test(path)&&
   !/\/(?:voices|voice-references|acknowledgments|discovery-review)(?:\/|$)/.test(path)&&!path.includes('?');
 const operationId=[data?.operationId,data?.idempotencyKey,data?.requestId].find(uuid)??crypto.randomUUID();
 return {operationId,tracked};
}

// One write owner per mounted family. A failed read never retries a write.
// Only identity and outcome metadata can survive navigation or reload.
export function settingTransport({api,scope,route,current,signal,show,retire,onSaved,
 storage=()=>globalThis.sessionStorage,changed=()=>{}}){
 const c=scope.userContext.context;
 const key='lifestream.setting-operation.v1/'+JSON.stringify([scope.principalId,c.effectiveUserId,scope.sessionId,
  c.generation,c.authorityRevision,scope.assistantId,scope.relationshipId,route.name]);
 let busy=false,checking=false;
 let pending=saved.get(key);
 try{
  const record=JSON.parse(storage()?.getItem(key)??'null');
  if(record&&uuid(record.operationId)&&typeof record.tracked==='boolean')pending={operationId:record.operationId,tracked:record.tracked};
 }catch{/* Storage is optional. */}
 const remember=value=>{
  pending=value;
  if(value)saved.set(key,value);else saved.delete(key);
  try{if(value)storage()?.setItem(key,JSON.stringify(value));else storage()?.removeItem(key);}catch{/* Only this document can retain the receipt. */}
  if(current())changed();
 };
 const check=async()=>{
  if(!pending||busy||checking||!current())return;
  const ticket=pending;
  if(!ticket.tracked){show('This owner requires its own operation review. Check its saved history before making another change.',true);return;}
  checking=true;changed();
  try{
   const value=await api('/api/auth/v1/settings-operations/'+ticket.operationId,{signal});
   if(!current()||ticket!==pending)return;
   if(value.schemaVersion!=='1.0.0'||value.operationId!==ticket.operationId||value.revision!==2||
      !['applied','refused'].includes(value.outcome)||!Number.isFinite(Date.parse(value.observedAt)))throw Error('Unconfirmed operation.');
   remember(null);
   if(value.outcome==='applied')onSaved();
   show(value.outcome==='applied'?'Change recorded. Reopen this section to see its current effective value.':
      'The change was refused. Reopen this section before trying again.',value.outcome==='refused');
   changed('reload');
  }catch(error){if(current()){if(denied(error))retire();else show('This operation is still unconfirmed. Check again without resubmitting.',true);}}
  finally{checking=false;if(current())changed();}
 };
 const request=async(path,options={})=>{
  if(!current()||signal.aborted)throw stale();
  const operation=writeKind(path,options);
  if(operation&&(pending||busy))throw Error('Check the pending change before submitting another one.');
  const headers={...options.headers};
  if(operation?.tracked)headers['x-lifestream-settings-operation']=operation.operationId;
  if(operation){busy=true;remember(operation);}
  try{
   if(!current())throw stale();
   const result=await api(path,{...options,headers,signal:options.signal?AbortSignal.any([signal,options.signal]):signal});
   if(!current())throw stale();
   if(operation){remember(null);onSaved();}
   return result;
  }catch(error){
   if(!current())throw stale();
   if(operation&&definite(error)&&error.code!=='settings_operation_exists')remember(null);
   if(denied(error)){retire();throw stale();}
   if(operation&&pending)throw Error('The outcome is unconfirmed. Check this operation before making another change.');
   // Expiration retires the incident viewer. It is not a conflict on
   // the saved Settings values or a reason to disable the entire panel.
   if(!operation&&error.status===409&&error.code==='incident_review_changed'&&
      /^\/api\/runtime\/v1\/incidents\/(current|media)\?/.test(path))throw error;
   if(error.status===409){changed('reload');throw Error('The saved version changed. Review the current version before applying edits.');}
   throw error;
  }finally{if(operation){busy=false;if(current())changed();}}
 };
 return {request,check,get pending(){return pending;},get busy(){return busy||checking;}};
}
