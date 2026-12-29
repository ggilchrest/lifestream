import {settingsControlFamilies,settingsRoutes} from './settings-routes.js';

// Each family is selected explicitly, even when two controls used to live
// behind the same hash. Keep these IDs stable for saved links and setup.
const owners=[
 'profile','voiceCandidates','cues','personalProfile','relationshipSetup','intake','records','replyPreferences',
 'inspection','initiativePolicy','discoveryPolicy','learning','insights','experiments','datasets','recovery',
 'session','device','sessionDefinition','handoff','account','memoryHistory','memory','conversation','initiative',
 'camera','notifications','connections','capabilities','people','memoryJobRetry'
];
const related={adaptations:'adaptations',skills:'skills',proposals:'proposals'};
const defaults={conversation:24,voice:2,settings:8,session:17,discovery:11,initiative:10};
const familyRoutes=settingsControlFamilies.flatMap(family=>family.relatedDestinations.map(destination=>{
 const route=settingsRoutes.find(item=>item.id===destination);
 const name=related[destination]??owners[family.inventoryRow-1];
 if(!route||!name)throw Error('Missing Settings owner.');
 return Object.freeze({name,destination,scope:family.scope,family:family.id,row:family.inventoryRow,
  label:family.destination===destination?family.label:route.label,placement:route.placement});
}));
export const settingsMigrations=Object.freeze(familyRoutes);
export function settingsOwnerFor(destination,family){
 return familyRoutes.find(row=>row.destination===destination&&row.family===family)??null;
}
export function savedSettingsLink(input){
 let url;
 try{url=new URL(input,'http://localhost/daily/');}catch{return null;}
 if(!['/daily/','/daily','/control/','/control','/control/security.html','/control/index.html'].includes(url.pathname))return null;
 const fragment=url.hash.slice(1).split('?'),legacy=fragment[0];
 const params=new URLSearchParams(fragment[1]??url.search);
 if(fragment.length>2||params.getAll('family').length>1||params.getAll('settings').length>1)return null;
 if(params.has('settings')&&legacy&&legacy!==params.get('settings'))return null;
 const destination=params.get('settings')??legacy;
 const candidates=familyRoutes.filter(item=>item.destination===destination);
 const row=params.has('family')?settingsOwnerFor(destination,params.get('family')):candidates.find(item=>item.row===defaults[destination])??candidates[0];
 if(!row)return null;
 const review=params.get('requestId');
 if(review!==null&&(params.getAll('requestId').length!==1||!/^[a-zA-Z0-9_-]{1,128}$/.test(review)||
   !['proposals','capabilities'].includes(destination)))return null;
 // Never forward arbitrary URL parameters, account selectors or actions.
 const next=new URLSearchParams({settings:destination,family:row.family});
 if(review)next.set('requestId',review);
 return {...row,requestId:review,href:'/daily/?'+next};
}

export function installSettingsLinks({navigation,ready,current,report,window:win=window}){
 let disposed=false,busy=false,waiting=null,counter=0,admitted=null,timer=null;
 const read=()=>{
  const link=savedSettingsLink(win.location.href);
  ++counter;admitted=null;waiting=link;
  if(link)wake();
 };
 const follow=async()=>{
  if(disposed||!waiting||busy||!ready())return;
  const owner=current();if(!owner)return;
  if(admitted!==null&&owner!==admitted){waiting=null;return;}
  const target=waiting,sequence=counter;
  admitted=owner;busy=true;
  const valid=()=>!disposed&&waiting===target&&counter===sequence&&owner===current();
  try{
   const loaded=await navigation.open();
   if(!valid())return;
   if(!loaded&&!navigation.search.snapshot().authenticated){report('Check your current access before opening the saved setting.');return;}
   const opened=await navigation.search.openFamily(target.family,target.destination,target.requestId);
   if(valid()&&!opened)report('This saved setting is unavailable for the current account or Assistant.');
  }catch{if(valid())report('Could not load the saved setting. Check access in Settings.');}
  finally{
   busy=false;
   if(counter===sequence)waiting=null;
   else if(waiting&&!disposed)wake();
  }
 };
 // The initial scope can publish several valid but incomplete projections.
 // Coalesce those notifications before the first directory read. Never replay
 // an action, or reuse the selection under a changed account.
 const wake=()=>{
  if(!waiting||disposed||busy)return;
  if(timer!==null)win.clearTimeout(timer);
  timer=win.setTimeout(()=>{timer=null;void follow();},120);
 };
 const events=['lifestream-assistant','lifestream-session-context','lifestream-shell-scope','lifestream-user-context','lifestream-audience'];
 for(const event of events)win.addEventListener(event,wake);
 win.addEventListener('hashchange',read);read();
 return {resume:wake,dispose(){disposed=true;waiting=null;if(timer!==null)win.clearTimeout(timer);for(const event of events)win.removeEventListener(event,wake);win.removeEventListener('hashchange',read);}};
}
