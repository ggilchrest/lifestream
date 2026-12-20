// Presentation only: all persistence, scope admission and geometry rules stay in
// the original owners injected below. No DOM, storage, API or authority is owned
// here. In particular, activityExpanded means pane visibility, not maximization.
const fields=new Set(['sidebarWidth','activityWidth']);
const scalarKeys=['actorId','effectiveUserId','sessionId','contextRef','contextGeneration','authorityRevision','endpointId','endpointRevision','sessionRevision','epoch'];
const referenceKeys=['authOwner','authSession','contextOwner','envelope','projectionOwner'];
const strings=['actorId','effectiveUserId','sessionId','contextRef','endpointId'];
const numbers=['contextGeneration','authorityRevision','endpointRevision','sessionRevision','epoch'];
const sameScope=(a,b)=>!!a&&!!b&&[...scalarKeys,...referenceKeys].every(key=>a[key]===b[key]);
const samePreferenceScope=(a,b)=>!!a&&!!b&&['actorId','effectiveUserId','endpointRef'].every(key=>a[key]===b[key]);
const finite=value=>typeof value==='number'&&Number.isFinite(value);

export function createPaneGeometryController({preferences,scope,viewportWidth,geometry,resizeWidth,normalize,defaults,onChange=()=>{}}){
 if(!preferences||['snapshot','update'].some(key=>typeof preferences[key]!=='function')||[scope,viewportWidth,geometry,resizeWidth,normalize,defaults,onChange].some(value=>typeof value!=='function'))throw Error('Original pane geometry owners are required.');
 let disposed=false,drag=null;
 const readScope=()=>{
  const value=scope();if(!value||strings.some(key=>typeof value[key]!=='string'||!value[key])||numbers.some(key=>!Number.isSafeInteger(value[key])||value[key]<0)||referenceKeys.some(key=>!value[key]||!['object','function'].includes(typeof value[key])))return null;
  return Object.fromEntries([...scalarKeys,...referenceKeys].map(key=>[key,value[key]]));
 };
 const capture=()=>{
  if(disposed)return null;
  try{
   const binding=readScope(),state=preferences.snapshot(),width=viewportWidth();
   if(!binding||!finite(width)||width<=0||!Number.isSafeInteger(state.generation)||!Number.isSafeInteger(state.revision)||!samePreferenceScope(state.scope,{actorId:binding.actorId,effectiveUserId:binding.effectiveUserId,endpointRef:binding.endpointId}))return null;
   const last=preferences.snapshot();if(!sameScope(binding,readScope())||state.generation!==last.generation||state.revision!==last.revision||!samePreferenceScope(state.scope,last.scope))return null;
   return {binding,generation:state.generation,revision:state.revision,preferenceScope:{...state.scope},values:state.values,width};
  }catch{return null;}
 };
 const project=(values,width)=>geometry(values,width);
 const bounds=(name,state)=>{
  const extreme=value=>normalize({...state.values,layout:{...state.values.layout,[name]:value}});
  const low=extreme(-Number.MAX_SAFE_INTEGER),high=extreme(Number.MAX_SAFE_INTEGER);
  return name==='sidebarWidth'?{min:low.layout[name],max:high.layout[name]}:{min:project(low,state.width)[name],max:project(high,state.width)[name]};
 };
 const resizable=(name,state)=>{
  if(!state||!fields.has(name))return false;
  const mode=project(state.values,state.width).mode;
  return name==='sidebarWidth'?mode==='split'&&state.values.layout.navigationExpanded:mode!=='single'&&state.values.layout.activityExpanded;
 };
 const view=state=>{
  const width=state?.width??viewportWidth(),values=state?.values??defaults(),projected=project(values,finite(width)&&width>0?width:320);
  return {...projected,bindingAvailable:!!state&&!disposed,navigationExpanded:values.layout.navigationExpanded,activityExpanded:values.layout.activityExpanded,
   separators:Object.fromEntries([...fields].map(name=>[name,{enabled:resizable(name,state),value:projected[name],...(state?bounds(name,state):{})}]))};
 };
 const read=()=>view(capture());
 const emit=()=>{const value=read();if(!disposed)onChange(value);return value;};
 const sameTicket=(ticket,state)=>!!ticket&&!!state&&sameScope(ticket.binding,state.binding)&&ticket.generation===state.generation&&ticket.revision===state.revision&&samePreferenceScope(ticket.preferenceScope,state.preferenceScope)&&ticket.width===state.width;
 const cancel=()=>{const active=!!drag;drag=null;return active;};
 const fail=()=>{cancel();emit();return false;};
 const write=(ticket,change)=>{
  const state=capture();if(!sameTicket(ticket,state))return fail();
  const values=structuredClone(state.values);change(values);
  const normalized=normalize(values);if(!normalized)return fail();
  if(JSON.stringify(normalized)===JSON.stringify(state.values))return false;
  // The existing owner has a generation CAS. Add a local revision check so a
  // Theme edit between drag events cannot be overwritten by an old value copy.
  if(!sameTicket(state,capture()))return fail();
  let result;try{result=preferences.update(normalized,state.generation);}catch{return fail();}
  if(result?.accepted!==true)return fail();
  const next=capture();
  if(!next||!sameScope(state.binding,next.binding)||state.generation!==next.generation||next.revision!==result.revision||!samePreferenceScope(state.preferenceScope,next.preferenceScope)){cancel();emit();return false;}
  if(drag){drag.revision=next.revision;if(!resizable(drag.name,next)||project(drag.values,drag.width).mode!==project(next.values,next.width).mode)cancel();}
  emit();return true;
 };
 const resize=(name,value,ticket)=>{
  if(!resizable(name,ticket)||!finite(value))return false;
  const limits=bounds(name,ticket);return write(ticket,values=>{values.layout[name]=Math.max(limits.min,Math.min(limits.max,value));});
 };
 const key=(name,key)=>{
  if(!fields.has(name)||!['ArrowLeft','ArrowRight','Home','End'].includes(key))return {handled:false,accepted:false};
  cancel();const state=capture();if(!resizable(name,state))return {handled:true,accepted:false};
  const limits=bounds(name,state),direction=name==='activityWidth'?-1:1;
  const value=key==='Home'?limits.min:key==='End'?limits.max:resizeWidth(state.values,state.width,name,(key==='ArrowRight'?16:-16)*direction);
  return {handled:true,accepted:resize(name,value,state)};
 };
 const beginDrag=(name,{pointerId,clientX,button=0}={})=>{
  cancel();const state=capture();if(button!==0||!Number.isSafeInteger(pointerId)||pointerId<0||!finite(clientX)||!resizable(name,state))return false;
  drag={...state,name,pointerId,clientX};return true;
 };
 const moveDrag=({pointerId,clientX}={})=>{
  if(!drag||pointerId!==drag.pointerId)return false;
  if(!finite(clientX))return fail();
  const ticket=drag,state=capture();if(!sameTicket(ticket,state)||!resizable(ticket.name,state))return fail();
  return resize(ticket.name,resizeWidth(ticket.values,ticket.width,ticket.name,(clientX-ticket.clientX)*(ticket.name==='activityWidth'?-1:1)),ticket);
 };
 const endDrag=({pointerId}={})=>{if(!drag||pointerId!==drag.pointerId)return false;return cancel();};
 const setPaneExpanded=(pane,expanded)=>{
  cancel();if(!['navigation','activity'].includes(pane)||typeof expanded!=='boolean')return false;
  const state=capture();if(!state)return false;
  return write(state,values=>{values.layout[pane==='navigation'?'navigationExpanded':'activityExpanded']=expanded;});
 };
 const resetLayout=()=>{cancel();const state=capture();return state?write(state,values=>{values.layout=structuredClone(defaults().layout);}):false;};
 const refresh=()=>{if(drag&&!sameTicket(drag,capture()))cancel();return emit();};
 return {read,refresh,key,beginDrag,moveDrag,endDrag,cancel,setPaneExpanded,resetLayout,
  dispose(){if(disposed)return;cancel();disposed=true;},get dragging(){return !!drag;}};
}
