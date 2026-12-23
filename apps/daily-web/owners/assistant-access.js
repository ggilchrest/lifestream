const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const positive=value=>Number.isSafeInteger(value)&&value>0;
const invalid=()=>new Error('Current Assistant access details are unavailable.');
// Project only bounded scalar metadata. Profiles may also contain persona text;
// no other response field is retained or rendered by this owner.
export function projectDailyAssistantAccess(value,targetId,owner){
 const assistant=value?.assistant,profiles=assistant?.profiles,relationships=value?.relationships;
 if(!uuid(targetId)||assistant?.assistantId!==targetId||!Array.isArray(profiles)||profiles.length!==1||!Array.isArray(relationships)||relationships.length>128)throw invalid();
 const profile=profiles[0];
 if(profile?.assistantId!==targetId||!uuid(profile.profileId)||profile.status!=='active'||!positive(profile.revision))throw invalid();
 const ids=new Set();
 for(const r of relationships){if(!r||Object.keys(r).sort().join(',')!=='assistantId,relationshipId,revision,status,userId'||r.assistantId!==targetId||r.userId!==owner.effectiveUserId||!uuid(r.relationshipId)||ids.has(r.relationshipId)||!positive(r.revision)||typeof r.status!=='string'||r.status.length>24)throw invalid();ids.add(r.relationshipId);}
 const active=relationships.filter(r=>r.status==='active');if(active.length>1)throw invalid();
 return {actorId:owner.actorId,effectiveUserId:owner.effectiveUserId,assistantId:assistant.assistantId,profileId:profile.profileId,profileRevision:profile.revision,profileStatus:profile.status,relationship:active.length?{relationshipId:active[0].relationshipId,userId:active[0].userId,revision:active[0].revision,status:active[0].status}:null};
}

// The server only includes Assistants this account may use. Keep the editor
// bound to a single selection, separate from switching the current chat.
export function installDailyAssistantAccess({anchor,items,currentId,isCurrent,mount,choose,draftCoordinator,document:doc=globalThis.document}){
 const root=doc.createElement('section'),picker=doc.createElement('div'),content=doc.createElement('div');
 const select=doc.createElement('select'),name=doc.createElement('strong'),use=doc.createElement('button');
 root.className='assistant-settings';picker.className='assistant-picker';
 root.append(picker,content);anchor.append(root);
 const profile=item=>item.profiles.find(p=>p.status==='active');
 const choices=items.filter(item=>profile(item)?.displayName?.trim()).sort((a,b)=>profile(a).displayName.localeCompare(profile(b).displayName));
 let disposed=false,selected=null,editor=null;
 const current=()=>!disposed&&root.isConnected&&isCurrent();
 const dispose=()=>{disposed=true;editor?.dispose();root.remove();};
 if(!choices.length){picker.textContent='No Assistants are available. Ask an administrator for access.';return {dispose};}
 const multiple=choices.length>1;
 if(multiple){
  const label=doc.createElement('label');label.textContent='Assistant';
  for(const item of choices){
   const option=doc.createElement('option');option.value=item.assistantId;option.textContent=profile(item).displayName;select.append(option);
  }
  label.append(select);picker.append(label);
 }else {name.textContent=profile(choices[0]).displayName;picker.append(name);}
 use.type='button';use.textContent='Use for chat';picker.append(use);
 const show=item=>{
  editor?.dispose();content.replaceChildren();selected=item;
  select.value=item.assistantId;
  use.hidden=currentId===item.assistantId;
  editor=mount(content,item,updatedName=>{
   if(!current()||item!==selected)return;
   if(multiple)select.selectedOptions[0].textContent=updatedName;else name.textContent=updatedName;
  });
 };
 const navigate=()=>draftCoordinator.requestNavigation({from:'assistants',to:'assistant-choice',proceed:()=>{}});
 select.onchange=async()=>{
  const next=choices.find(item=>item.assistantId===select.value);
  if(!current()||!next||next===selected)return;
  select.value=selected.assistantId;
  if(await navigate()&&current())show(next);
 };
 use.onclick=async()=>{
  const choice=selected;
  if(!current()||use.disabled||!await navigate()||!current()||selected!==choice)return;
  use.disabled=select.disabled=true;
  try {await choose(choice);}
  finally {if(current())use.disabled=select.disabled=false;}
 };
 show(choices.find(item=>item.assistantId===currentId)??choices[0]);
 return {dispose};
}
