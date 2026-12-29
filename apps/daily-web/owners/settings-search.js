import {createSettingsDirectory} from './settings.js';
import {settingsRoutes} from './settings-routes.js';

const navigable=new Set(['supported','inherited','limited']);
const states=new Map([['supported','Supported'],['inherited','Inherited'],['limited','Limited'],['pending','Pending'],['unavailable','Unavailable']]);

// Daily presents the existing directory; it owns neither settings nor authority.
// resolveDestination(id, {settingsFamily}) returns a current admitted owner:
// {state, open(intent)}. A route can expose different owners for each family.
// An absent owner stays unavailable; there is no hash, URL or Console fallback.
export function installDailySettingsSearch({anchor,api,scope,resolveDestination=()=>null,canRefresh=()=>true,document:doc=globalThis.document,window:win=globalThis.window}){
 let disposed=false,navigationSequence=0;
 const selected=()=>{
  try{return !disposed&&!doc.hidden&&doc.documentElement.dataset.audienceProtected!=='true'&&canRefresh()?scope():null;}
  catch{return null;}
 };
 // The reused owner also serves onboarding. Search needs only availability
 // metadata: do not forward its optional voice, pairing, media or setup probes.
 const readOnlyApi=async(path,options={})=>{
  const value=selected(),assistant=encodeURIComponent(value?.assistantId??''),relationship=encodeURIComponent(value?.relationshipId??'');
  const paths=new Set(['/api/auth/v1/session','/api/auth/v1/user-context','/api/admin/v1/people/me','/api/runtime/v1/session-context']);
  if(assistant){paths.add('/api/admin/v1/assistants/'+assistant);paths.add('/api/authority/v1/assistants/'+assistant+'/availability');}
  if(assistant&&relationship)paths.add('/api/admin/v1/assistants/'+assistant+'/relationships/'+relationship);
  if(!value)throw Object.assign(Error('Settings scope is unavailable.'),{status:401});
  if((options.method??'GET')!=='GET'||options.body!==undefined||!paths.has(path))throw Object.assign(Error('This Settings directory reads availability metadata only.'),{status:503});
  return api(path,{method:'GET'});
 };
 const resolve=(id,settingsFamily)=>{
  if(!model.scopeIsCurrent()||!selected())return {state:'unavailable'};
  try{
   const owner=resolveDestination(id,{settingsFamily});
   return owner&&states.has(owner.state)?owner:{state:'unavailable'};
  }catch{return {state:'unavailable'};}
 };
 const navigate=async(id,intent)=>{
  if(!intent.isCurrent()||!model.scopeIsCurrent())return false;
  const owner=resolve(id,intent.settingsFamily),ticket=navigationSequence;
  if(!navigable.has(owner.state)||typeof owner.open!=='function')return false;
  const isCurrent=()=>!disposed&&ticket===navigationSequence&&!!selected()&&intent.isCurrent()&&model.scopeIsCurrent()&&navigable.has(resolve(id,intent.settingsFamily).state);
  if(!isCurrent())return false;
  const result=await owner.open({...intent,isCurrent});
  return result!==false&&isCurrent();
 };
 const model=createSettingsDirectory({api:readOnlyApi,scope:selected,navigate,navigateExternal:(href,intent)=>{
  const route=settingsRoutes.find(item=>item.external&&item.href===href);
  const family=route&&model.snapshot().results.find(item=>item.relatedDestinations.includes(route.id));
  return family?navigate(route.id,{...intent,settingsFamily:family.id}):false;
 }});
 const section=doc.createElement('section');section.setAttribute('aria-label','Find a setting');
 const heading=doc.createElement('h3');heading.textContent='Find a setting';
 const scopeHeader=doc.createElement('p');scopeHeader.dataset.settingsSearchScope='';
 const form=doc.createElement('form'),label=doc.createElement('label'),query=doc.createElement('input');
 label.textContent='Search settings descriptions';query.type='search';query.maxLength=200;query.autocomplete='off';query.setAttribute('aria-label','Search settings descriptions');label.append(query);
 const refreshButton=doc.createElement('button');refreshButton.type='button';refreshButton.textContent='Check current availability';form.append(label,refreshButton);
 const status=doc.createElement('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const results=doc.createElement('div');results.setAttribute('aria-label','Settings search results');
 const explanation=doc.createElement('p');explanation.textContent='Search covers authorized control labels, help and synonyms. Saved values and limits appear in their existing owners. No settings change here.';
 section.append(heading,scopeHeader,form,status,results,explanation);anchor.append(section);
 const scopeLabel=kind=>({account:'Account security and session controls · real signed-in account',self:'Personal settings · active account',assistant:'Selected Assistant',relationship:'Active account and selected Assistant relationship',session:'Current logical session and endpoint',capabilities:'Selected Assistant · authorized requests and grants',administration:'Installation · real administrator authority'}[kind]??'Current authorized owner');
 const clear=()=>{navigationSequence++;model.invalidate();};
 const render=state=>{
  if(state.authenticated&&!model.scopeIsCurrent()){clear();return;}
  query.value=state.query;query.disabled=!state.authenticated;refreshButton.disabled=!selected();
  const effective=state.authenticated?selected()?.userContext:null;
  scopeHeader.textContent=effective?.impersonating?'Active account: '+effective.effectiveUser.username+' · real administrator: '+effective.actor.username:state.authenticated?'Current authenticated account'+(state.hasAssistant?' · selected Assistant':' · no Assistant selected'):'Settings scope has not been checked.';
  status.textContent=state.status;results.replaceChildren();
  for(const family of state.results){
   const row=doc.createElement('section');row.dataset.settingsFamily=family.id;
   const title=doc.createElement('h4'),help=doc.createElement('p'),effectiveScope=doc.createElement('p');
   title.textContent=family.label;help.textContent=family.help;effectiveScope.textContent='Scope: '+scopeLabel(family.scope);row.append(title,help,effectiveScope);
   for(const id of family.relatedDestinations){
    const route=settingsRoutes.find(item=>item.id===id);if(!route)continue;
    const owner=resolve(id,family.id),availability=doc.createElement('p');availability.dataset.settingsDestination=id;
    const available=navigable.has(owner.state)&&typeof owner.open==='function',label=typeof owner.label==='string'&&owner.label.length>0&&owner.label.length<=80?owner.label:route.label;
    availability.textContent=label+' · '+(available?states.get(owner.state):owner.state==='pending'?'Pending':'Unavailable')+(available?'':' in this Daily view.');row.append(availability);
    if(!available)continue;
    const button=doc.createElement('button');button.type='button';button.textContent='Open '+label;button.dataset.settingsDestination=id;
    button.onclick=async()=>{
     if(button.disabled||!model.scopeIsCurrent())return;
     const ticket=++navigationSequence;button.disabled=true;
     try{if(!await model.open(family.id,id)&&ticket===navigationSequence&&model.scopeIsCurrent())status.textContent='This destination is unavailable in the current scope. Check availability again.';}
     catch{if(ticket===navigationSequence&&model.scopeIsCurrent())status.textContent='This destination could not be opened. Check availability again.';}
     finally{if(!disposed&&ticket===navigationSequence&&button.isConnected)button.disabled=false;}
    };
    row.append(button);
   }
   results.append(row);
  }
  if(!state.results.length){const empty=doc.createElement('p');empty.textContent=state.authenticated?'No authorized control descriptions match.':'Check current availability to search settings.';results.append(empty);}
 };
 const unsubscribe=model.subscribe(render);
 const refresh=async()=>{clear();if(!selected())return false;return model.refresh();};
 // A new query replaces the navigation intent as well as its result rows.
 // Retire the old owner's asynchronous guard before rendering the new search.
 const search=value=>{const next=String(value??'').slice(0,200);if(next!==model.snapshot().query)navigationSequence++;return model.search(next);};
 query.oninput=()=>search(query.value);form.onsubmit=event=>{event.preventDefault();if(!query.disabled)search(query.value);};refreshButton.onclick=refresh;
 const events=['lifestream-auth','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-audience','lifestream-effective-subject','lifestream-user-context','lifestream-settings-destinations'];
 for(const name of events)win.addEventListener(name,clear);
 const visibility=()=>{if(doc.hidden)clear();};doc.addEventListener('visibilitychange',visibility);
 const dispose=()=>{if(disposed)return;disposed=true;navigationSequence++;unsubscribe();model.dispose();for(const name of events)win.removeEventListener(name,clear);doc.removeEventListener('visibilitychange',visibility);win.removeEventListener('pagehide',dispose);section.remove();};
 win.addEventListener('pagehide',dispose);
 return {refresh,invalidate:clear,dispose,openFamily:(family,destination,requestId)=>model.open(family,destination,requestId),search(value){return search(value);},snapshot(){if(model.snapshot().authenticated&&!model.scopeIsCurrent())clear();return model.snapshot();}};
}
