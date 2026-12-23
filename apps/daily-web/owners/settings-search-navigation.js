import {installDailySettingsSearch} from './settings-search.js';

// Each exact control family requires its own mounted owner. Shared route
// metadata does not make another control, editor or administration available.
const families=new Map([['settings:family-8','replyPreferences'],['voice:family-2','voiceCandidates'],['account:family-21','account'],['session:family-17','session'],['conversation:family-24','conversation'],['conversation:family-26','camera'],['conversation:family-23','memory'],['discovery:family-11','discoveryPolicy'],['discovery:family-12','learning'],['discovery:family-31','memoryJobRetry'],['initiative:family-10','initiativePolicy'],['conversation:family-25','initiative']]);
const binding=value=>value?JSON.stringify([value.principalId,value.sessionId,value.userContext?.contextRef,value.userContext?.context?.generation,value.userContext?.context?.authorityRevision,value.assistantId,value.profileId,value.profileRevision,value.relationshipId,value.endpointRef,value.endpointRevision,value.contextGeneration,value.scopeFence]):null;
export function installDailySettingsNavigation({dialog,anchor,api,scope,owners,requestNavigation,prepareOpen=()=>{},onOpen=()=>{},document:doc=globalThis.document,window:win=globalThis.window}){
 let disposed=false,generation=0;
 const selected=()=>!disposed&&dialog.isConnected&&dialog.open?scope():null;
 const available=owner=>{try{return typeof owner?.open==='function'&&owner.available()===true;}catch{return false;}};
 const resolveDestination=(id,{settingsFamily})=>{
  const name=families.get(id+':'+settingsFamily),owner=owners[name];
  if(!selected()||!available(owner))return {state:'unavailable'};
  return {state:owner.state==='limited'?'limited':'supported',...(typeof owner.label==='string'&&owner.label.length>0&&owner.label.length<=80?{label:owner.label}:{}),async open(intent){
   const key=binding(selected()),ticket=generation;let committed=false,opened;
   const current=()=>!disposed&&ticket===generation&&key!==null&&binding(selected())===key&&intent.isCurrent()&&available(owner);
   if(!current())return false;
   const accepted=await requestNavigation({from:'settings',to:name,proceed:()=>{
    // The original draft coordinator can wait for a user's decision. Recheck
    // both the scope and the actual owner immediately before navigating.
    if(!current())return;opened=Promise.resolve(owner.open({isCurrent:current}));committed=true;
   }});
   return accepted!==false&&committed&&(await opened)!==false;
  }};
 };
 const search=installDailySettingsSearch({anchor,api,scope:selected,canRefresh:()=>!!selected(),resolveDestination,document:doc,window:win});
 const invalidate=()=>{generation++;search.invalidate();};
 const close=()=>invalidate();dialog.addEventListener('cancel',close);dialog.addEventListener('close',close);
 const dispose=()=>{if(disposed)return;disposed=true;generation++;dialog.removeEventListener('cancel',close);dialog.removeEventListener('close',close);win.removeEventListener('pagehide',dispose);search.dispose();};
 win.addEventListener('pagehide',dispose);
 return {destination(id,settingsFamily){return resolveDestination(id,{settingsFamily});},async open({refresh=true}={}){if(disposed)return false;invalidate();prepareOpen();if(!dialog.open)dialog.showModal();onOpen();return refresh?search.refresh():true;},invalidate,dispose,search};
}
