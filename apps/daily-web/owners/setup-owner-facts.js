// Read-only reminder metadata. The caller's real owner binding is the authority;
// scopeKey is only a checklist correlation value and is never sent to an API.
const ids=['account','assistant','device','privacy','profile','relationship','voice','appearance'];
const token=value=>typeof value==='string'&&value.length>0&&value.length<=256;
const revision=value=>Number.isSafeInteger(value)&&value>=0;
const denied=error=>[401,403,423].includes(error?.status);

export function createDailySetupFactsReader({capture,isCurrentOwner,api,admitProducer,readRelationshipFact}){
 let sequence=0;
 return {async readFacts({scopeKey,isCurrent}){
  const ticket=++sequence,retired=Symbol('retired');let owner;
  const unavailable=()=>({scopeKey,facts:ids.map(id=>({id,state:'unavailable',basis:'unavailable'}))});
  try{owner=capture();}catch{return unavailable();}
  const current=()=>{try{return ticket===sequence&&isCurrent()===true&&!!owner&&isCurrentOwner(owner)===true;}catch{return false;}};
  const guard=()=>{if(!current())throw retired;};
  const valid=owner&&owner.binding&&['principalId','sessionId','effectiveUserId','endpointId'].every(key=>token(owner[key]))&&revision(owner.sessionRevision)&&revision(owner.endpointRevision);
  if(!valid||!current())return unavailable();
  // Only bounded scalar metadata enters a basis. Never retain response bodies,
  // credentials, names, profile prose or opaque owner references in facts.
  const base=[owner.principalId,owner.sessionId,owner.effectiveUserId,owner.endpointId,owner.sessionRevision,owner.endpointRevision];
  const facts=new Map(),fact=(id,state,metadata)=>facts.set(id,{id,state,basis:JSON.stringify([...base,...metadata])});
  const get=async(path,optional=false)=>{
   guard();try{const value=await api(path);guard();return value;}
   catch(error){guard();if(error===retired||denied(error)||!optional)throw retired;return null;}
  };
  try{
   const session=await get('/api/auth/v1/session');guard();
   if(session?.principalId!==owner.principalId||session?.sessionId!==owner.sessionId)throw retired;
   const context=await get('/api/runtime/v1/session-context');guard();
   const shell=context?.shellPreferenceScope,scope=shell?.scope,endpoint=context?.endpoint;
   if(context?.ended!==false||context.revision!==owner.sessionRevision||context.contextGeneration!==owner.sessionRevision||
     !admitProducer('shell-preferences',shell?.producerPin)||shell?.authenticatedSessionId!==owner.sessionId||
     scope?.actorId!==owner.principalId||scope?.effectiveUserId!==owner.effectiveUserId||scope?.endpointRef!==owner.endpointId||
     endpoint?.endpointId!==owner.endpointId||endpoint.configurationRevision!==owner.endpointRevision)throw retired;
   fact('account','complete',[]);fact('device','complete',[]);
   if(token(owner.assistantId))fact('assistant','complete',[owner.assistantId,token(owner.profileId)?owner.profileId:null,revision(owner.profileRevision)?owner.profileRevision:null]);
   if(typeof readRelationshipFact==='function'){
    guard();let checked;try{checked=await readRelationshipFact({isCurrent:current});}catch{checked=null;}guard();
    if(checked?.id==='relationship'&&['complete','missing','unavailable','changed'].includes(checked.state)&&token(checked.basis))facts.set('relationship',{id:'relationship',state:checked.state,basis:checked.basis});
   }else{
    const relationship=owner.relationship;
    if(token(owner.assistantId)&&token(relationship?.id)&&relationship.userId===owner.effectiveUserId&&revision(relationship.revision))
     fact('relationship',['active','skipped'].includes(relationship.status)?'complete':'unavailable',[owner.assistantId,relationship.id,relationship.revision,['active','skipped'].includes(relationship.status)?relationship.status:null]);
   }
   if(token(owner.assistantId)&&context.runtimeSelfContext?.modalityFacts?.speechGeneration?.configured===true)
    fact('voice','complete',[owner.assistantId,'speech-generation-configured']);
   const privacy=await get('/api/runtime/v1/audience/personal-session',true);guard();
   if(typeof privacy?.privateAllowed==='boolean'&&revision(privacy.revision)&&token(privacy.personalSessionEpoch)&&['locked','unlocked'].includes(privacy.personalSessionState)){
    const unlocked=privacy.privateAllowed&&privacy.personalSessionState==='unlocked'&&token(privacy.personalSessionId);
    fact('privacy',unlocked?'complete':'missing',[privacy.revision,privacy.personalSessionEpoch,privacy.privateAllowed,privacy.personalSessionState]);
   }
   const people=await get('/api/admin/v1/people/me',true);guard();
   if(people?.identity?.principalId===owner.effectiveUserId&&token(people.identity.userId)&&Array.isArray(people.profiles)){
    const active=people.profiles.find(item=>item?.userId===people.identity.userId&&item.status==='active'&&token(item.profileId)&&revision(item.revision));
    fact('profile',active?'complete':'missing',active?[active.profileId,active.revision]:[]);
   }
   const presentation=await get('/api/runtime/v1/presentation',true);guard();
   if(presentation?.endpointId===owner.endpointId&&presentation.selection&&presentation.neutral&&Array.isArray(presentation.packages)){
    const selection=presentation.selection,chosen=selection.override??selection.default;
    if(chosen&&token(chosen.id)&&token(chosen.digest)&&revision(chosen.revision)&&revision(selection.overrideRevision)&&
      [presentation.neutral,...presentation.packages].some(item=>item?.id===chosen.id&&item.digest===chosen.digest))
     fact('appearance','complete',[chosen.id,chosen.digest,chosen.revision,selection.overrideRevision]);
   }
   guard();return {scopeKey,facts:ids.map(id=>facts.get(id)??{id,state:'unavailable',basis:JSON.stringify([...base,'unavailable'])})};
  }catch{return unavailable();}
 }};
}
