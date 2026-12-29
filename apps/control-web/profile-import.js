// Review files and historical revisions against the original account, view
// and Assistant. A successful write creates only a draft.
const settingNames={
  displayName:'Name',corePersona:'Identity and boundaries',adaptivePersonaPolicy:'Learning rules',
  voiceProfile:'Voice',embodimentProfile:'Embodiment',presentationProfile:'Appearance',providerProfile:'Providers'
};
const personaNames={canonicalName:'Assistant name',identityStatement:'Description',values:'Values',
  prohibitions:'Prohibitions',relationshipBoundaries:'Relationship boundaries',styleBoundaries:'Style boundaries'};
const dimensionNames={minimum:'Minimum',maximum:'Maximum',valueType:'Type',baseline:'Baseline',
  maxDeltaPerDreamingRun:'Maximum change per review',maxDeltaPer30Days:'Maximum change in 30 days',
  minimumIndependentEvidence:'Independent evidence required',confidenceThreshold:'Confidence threshold',
  reviewAfterDays:'Review interval in days',activation:'Approval',sensitive:'Sensitive'};
function changes(before,after,fields){
  const rows=[];
  const difference=(name,a,b)=>{
    if(JSON.stringify(a)!==JSON.stringify(b))rows.push([name,a,b]);
  };
  for(const key of fields){
    if(key==='corePersona'){
      for(const [field,name] of Object.entries(personaNames))
        difference(name,before[key]?.[field],after[key]?.[field]);
    }else if(key==='adaptivePersonaPolicy'){
      const dimensions=source=>new Map((source[key]?.dimensions??[]).map(d=>[d.key,d]));
      const a=dimensions(before),b=dimensions(after);
      for(const topic of new Set([...a.keys(),...b.keys()])){
        const name=topic.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase());
        if(!a.has(topic)||!b.has(topic))difference(name,a.get(topic),b.get(topic));
        else for(const [field,description] of Object.entries(dimensionNames))
          difference(name+' · '+description,a.get(topic)[field],b.get(topic)[field]);
      }
    }else difference(settingNames[key],before[key],after[key]);
  }
  return rows;
}
function describe(value){
  if(value==null)return 'Not set';
  if(Array.isArray(value))return value.map(text=>'• '+text).join('\n');
  if(typeof value==='object')return Object.entries(value).filter(([key])=>key!=='key')
    .map(([key,item])=>(dimensionNames[key]??key)+' · '+describe(item)).join('\n');
  if(value===true)return 'Yes';
  if(value===false)return 'No';
  if(value==='humanApproval')return 'Review required';
  if(value==='automatic')return 'Automatic';
  return String(value);
}
const chooseMessage='Choose a definition for the selected Assistant.';
const mismatch='The Assistant or account changed. Reopen the profile and review the file again.';
function readDefinition(text,id){
  let definition;
  try{definition=JSON.parse(text);}catch{throw Error('Choose a valid JSON definition.');}
  if(!definition||typeof definition!=='object'||Array.isArray(definition))throw Error(chooseMessage);
  const wrapped=Object.hasOwn(definition,'profile')||Object.hasOwn(definition,'profiles');
  if(wrapped){
    if(definition.schemaVersion!=='1.0.0'||definition.dataScope!=='assistant-profiles'||definition.assistantId!==id||
       Object.hasOwn(definition,'profile')===Object.hasOwn(definition,'profiles')||
       Object.keys(definition).some(key=>!['profile','profiles','schemaVersion','dataScope','assistantId','exportedAt','expectedRevision'].includes(key)))
      throw Error(chooseMessage);
    if(Object.hasOwn(definition,'profiles')&&(!Array.isArray(definition.profiles)||!definition.profiles.length||
       definition.profiles.some(profile=>profile?.assistantId!==id)))throw Error(chooseMessage);
  }
  const profile=wrapped?(Object.hasOwn(definition,'profiles')?definition.profiles.at(-1):definition.profile):definition;
  if(!profile||typeof profile!=='object'||Array.isArray(profile)||
     (Object.hasOwn(profile,'assistantId')&&profile.assistantId!==id))throw Error(chooseMessage);
  return {profile,expected:wrapped?definition.expectedRevision:undefined};
}
const add=(parent,tag,label)=>{
  const el=document.createElement(tag);el.textContent=label;parent.append(el);return el;
};
export function installProfileTransfer({api,selection,updated,show}){
  const $=id=>document.getElementById(id);
  const form=$('profile-form'),actions=form.querySelector('.actions');
  const open=add(actions,'button','Import definition');
  open.type='button';open.className='quiet';
  const input=document.createElement('input');
  input.type='file';input.accept='application/json,.json';input.hidden=true;actions.append(input);
  const dialog=document.createElement('dialog');
  dialog.className='record-dialog definition-review';dialog.id='definition-review';
  dialog.setAttribute('aria-labelledby','definition-title');
  document.body.append(dialog);
  let epoch=0,choice=null,pending=null;
  function retire(){
    ++epoch;choice=pending=null;input.value='';
    if(dialog.open)dialog.close();
    dialog.replaceChildren();
  }
  const authorized=()=>!document.hidden&&document.documentElement.dataset.audienceProtected!=='true'&&
    (window.lifestreamAuth.mode==='fixture'||!!window.lifestreamAuth.session);
  function begin(){
    retire();
    const {assistant,profile,version}=selection();
    if(!assistant||!profile||form.inert||!authorized())return null;
    const ticket=epoch,id=assistant.assistantId;
    const session=window.lifestreamAuth.session;
    return {assistant,profile,id,path:'/api/admin/v1/assistants/'+id,session,
      activeRevision:assistant.activeProfile?.revision??null,
      current:()=>ticket===epoch&&authorized()&&window.lifestreamAuth.session===session&&
        selection().version===version&&selection().assistant===assistant&&selection().profile===profile};
  }
  async function binding(scope){
    if(!scope.current())throw Error(mismatch);
    if(!scope.session)return {};
    const context=await window.lifestreamAuth.request('/api/auth/v1/user-context');
    if(!scope.current()||!context.contextRef||context.impersonating!==false||
       context.actor?.principalId!==scope.session.principalId||context.context?.effectiveUserId!==scope.session.principalId||
       (scope.ref&&scope.ref!==context.contextRef))throw Error(mismatch);
    scope.ref=context.contextRef;
    return {'x-lifestream-user-context':scope.ref};
  }
  async function save(scope,suffix,body,success){
    if(!scope.current()||scope.writing)return;
    scope.writing=true;
    const button=dialog.querySelector('[data-save-definition]');
    if(button)button.disabled=true;
    try{
      const headers=await binding(scope);
      if(!scope.current())return;
      const result=await api(scope.path+suffix,{headers,method:'POST',body:JSON.stringify(body)});
      if(!scope.current())return;
      const next=await api(scope.path,{headers});
      if(!scope.current())return;
      const draft=next.profiles.at(-1);
      if(next.assistantId!==scope.id||result.profile?.profileId!==draft?.profileId||
          draft?.status!=='draft'||draft.revision!==scope.profile.revision+1||
          (next.activeProfile?.revision??null)!==scope.activeRevision)throw Error(mismatch);
      retire();updated(next);show(success(draft.revision));
    }catch(error){
      if(!scope.current())return;
      retire();
      show(error.status===409?mismatch:'Could not confirm the saved draft. Reopen the Assistant to check its revisions.',true);
    }
  }
  function review(scope,value){
    if(!scope.current())return;
    if(value.previewOnly!==true||value.assistantId!==scope.id||value.draft?.assistantId!==scope.id||
       value.draft.status!=='draft'||value.draft.revision!==scope.profile.revision+1||
       (value.activeProfile?.revision??null)!==scope.activeRevision||
       !Array.isArray(value.changedFields)||value.changedFields.some(key=>!Object.hasOwn(settingNames,key)))throw Error(mismatch);
    const draft=value.draft;
    pending=scope;
    add(dialog,'p','PROFILE IMPORT').className='eyebrow';
    add(dialog,'h2','Review definition').id='definition-title';
    add(dialog,'p',scope.profile.displayName+' · Revision '+scope.profile.revision);
    const proposals=changes(scope.profile,draft,value.changedFields);
    add(dialog,'p',proposals.length?
      'Compare the latest saved settings with the proposed changes. Saving a draft leaves the active profile in place.':
      'This file matches the latest saved settings. There is nothing to save.');
    const list=add(dialog,'div','');list.className='definition-changes';
    for(const [name,existing,proposed] of proposals){
      const section=add(list,'section','');
      add(section,'h3',name);
      const items=add(section,'dl','');
      for(const [label,record] of [['Current',existing],['Proposed',proposed]]){
        const pair=add(items,'div','');
        add(pair,'dt',label);add(pair,'dd',describe(record));
      }
    }
    const controls=add(dialog,'div','');controls.className='actions';
    const cancel=add(controls,'button','Cancel');cancel.className='secondary';cancel.onclick=retire;
    const confirm=add(controls,'button','Save as draft');
    confirm.dataset.saveDefinition='';confirm.disabled=!proposals.length;
    confirm.onclick=()=>{
      if(pending!==scope||!scope.current()||!dialog.open||confirm.disabled)return;
      const record=Object.fromEntries(Object.keys(settingNames).map(key=>[key,draft[key]]));
      void save(scope,'/revisions',{...record,expectedRevision:scope.profile.revision,expectedActiveRevision:scope.activeRevision},
        revision=>'Revision '+revision+' saved as a draft. Choose Apply changes to activate it.');
    };
    dialog.showModal();cancel.focus({preventScroll:true});dialog.scrollTop=0;
  }
  open.onclick=()=>{
    const scope=begin();if(!scope){show('Select an Assistant first.',true);return;}
    choice=scope;input.click();
  };
  input.onchange=async()=>{
    const file=input.files?.[0],scope=choice;input.value='';choice=null;
    if(!file||!scope?.current())return;
    try{
      if(!file.size||file.size>2097152)throw Error('Choose a JSON file between 1 byte and 2 MiB.');
      const headers=await binding(scope);
      if(!scope.current())return;
      const {profile,expected}=readDefinition(await file.text(),scope.id);
      if(!scope.current())return;
      if(expected!==undefined&&expected!==scope.profile.revision)throw Error(mismatch);
      const value=await api(scope.path+'/import',{method:'POST',headers,body:JSON.stringify({
        schemaVersion:'1.0.0',dataScope:'assistant-profiles',assistantId:scope.id,expectedRevision:scope.profile.revision,
        expectedActiveRevision:scope.activeRevision,profile})});
      await binding(scope);
      if(!scope.current())return;
      show('Definition preview only. Nothing was activated or saved.');
      review(scope,value);
    }catch(error){if(scope.current())show(error.message,true);}
  };
  $('export').onclick=async()=>{
    const scope=begin();if(!scope)return;
    try{
      const headers=await binding(scope);if(!scope.current())return;
      const body=await api(scope.path+'/export',{headers});
      await binding(scope);if(!scope.current())return;
      if(body.assistantId!==scope.id||body.dataScope!=='assistant-profiles'||
        body.profiles.at(-1)?.profileId!==scope.profile.profileId||body.profiles.some(p=>p.assistantId!==scope.id))throw Error(mismatch);
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([JSON.stringify(body,null,2)],{type:'application/json'}));
      link.download='assistant-'+scope.id+'.json';
      try{link.click();}finally{URL.revokeObjectURL(link.href);}
      show('Assistant definition exported.');
    }catch(error){if(scope.current())show(error.message,true);}
  };
  $('rollback-results').onclick=event=>{
    const button=event.target.closest('[data-rollback-id]');
    if(!button||button.disabled)return;
    const scope=begin();if(!scope)return;
    const target=scope.assistant.profiles.find(p=>p.status==='superseded'&&p.profileId===button.dataset.rollbackId);
    if(!target)return;
    button.disabled=true;
    void save(scope,'/rollback',{profileId:target.profileId,expectedActiveRevision:scope.activeRevision,expectedRevision:scope.profile.revision},
      revision=>'Revision '+revision+' prepared from revision '+target.revision+'. Review it and choose Apply changes.')
      .finally(()=>{button.disabled=false;});
  };
  dialog.oncancel=event=>{event.preventDefault();retire();};
  dialog.onclose=()=>{if(!dialog.open&&pending)retire();};
  form.addEventListener('input',event=>{if(event.target!==input)retire();});
  for(const event of ['lifestream-auth','lifestream-assistant','lifestream-audience','lifestream-user-context','hashchange','pagehide'])
    window.addEventListener(event,retire);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)retire();});
}
