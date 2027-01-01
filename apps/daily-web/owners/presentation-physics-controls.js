import {createPhysicsPreferences,defaultPhysicsSettings,checkedPhysicsSettings,physicsPreferenceScope} from './presentation-physics-preferences.js';
// This component never selects a model or grants output. Its host supplies the
// exact current renderer ticket after authenticated catalog/resource validation.
export function installPresentationPhysicsControls({anchor,document:doc=anchor.ownerDocument,storage=null,capture,isCurrent,readModel,setSettings,setSolver,playLoop,pause,seek}){
 const section=doc.createElement('section');section.setAttribute('aria-label','Appearance motion');const heading=doc.createElement('h3');heading.textContent='Appearance motion';section.append(heading);
 const note=doc.createElement('p');note.textContent='Visual settings for this appearance on this device. New appearances start with the supplied source defaults; prior Asset Lab browser overrides are not imported.';section.append(note);
 const fieldset=doc.createElement('fieldset');fieldset.disabled=true;section.append(fieldset);const fields={};
 const solverLabel=doc.createElement('label'),solver=doc.createElement('select'),solverInfo=doc.createElement('p');
 solverLabel.textContent='Physics solver';solver.name='appearancePhysicsSolver';
 for(const [value,label] of [['current','Current'],['plotphysics','PlotPhysics (preview)']]){
  const option=doc.createElement('option');option.value=value;option.textContent=label;solver.append(option);
 }
 solverInfo.setAttribute('role','status');solverLabel.append(solver);fieldset.append(solverLabel,solverInfo);
 let lastSolverInfo='';
 function showSolver(){
  const adapter=boundModel?.adapter;
  const available=typeof adapter?.selectSolver==='function'&&typeof setSolver==='function';
  const value=available?adapter.solver:'current';
  const settings=available?adapter.settings:null;
  const enabled=settings?.soft&&settings.softIntensity>0;
  const key=available?value+(adapter.solverFailed?'-failed':enabled?'-enabled':'-disabled'):'unavailable';
  if(key===lastSolverInfo)return;
  lastSolverInfo=key;solver.disabled=!available;solver.value=value;
  solverInfo.textContent=!available?'PlotPhysics requires a supported pair of soft-tissue joints.':
   adapter.solverFailed?'PlotPhysics stopped. The current solver is active again.':
   !enabled?'Turn on soft-tissue movement with a nonzero intensity and apply physics to compare.':
   value==='plotphysics'?'PlotPhysics controls paired soft-tissue movement for this view. Hair and collision still use the current solver.':
   'Switch instantly to compare soft-tissue movement on an adult avatar. This preview applies to this web view only.';
 }
 for(const [toggle,intensity,label]of [['hair','hairIntensity','Hair sway'],['collision','collisionIntensity','Hair/body collision'],['soft','softIntensity','Soft-tissue movement']]){
  const row=doc.createElement('div'),labelNode=doc.createElement('label'),enabled=doc.createElement('input'),rangeLabel=doc.createElement('label'),range=doc.createElement('input'),output=doc.createElement('output');enabled.type='checkbox';enabled.name=toggle;labelNode.textContent=label;labelNode.append(enabled);rangeLabel.textContent=label+' intensity';range.type='range';range.name=intensity;range.min='0';range.max='2';range.step='0.05';rangeLabel.append(range,output);row.append(labelNode,rangeLabel);fieldset.append(row);fields[toggle]=enabled;fields[intensity]=range;
  const paint=()=>{range.disabled=!enabled.checked;output.textContent=Math.round(Number(range.value)*100)+'%';};enabled.onchange=paint;range.oninput=paint;range.paint=paint;
 }
 const button=label=>{const b=doc.createElement('button');b.type='button';b.textContent=label;fieldset.append(b);return b;};const apply=button('Apply physics'),reset=button('Reset physics defaults');
 const animationLabel=doc.createElement('label'),animation=doc.createElement('select');animationLabel.textContent='Animation loop';animation.setAttribute('aria-label','Appearance animation');animationLabel.append(animation);fieldset.append(animationLabel);const play=button('Play loop'),resetLoop=button('Use default loop'),stop=button('Pause animation');
 const seekLabel=doc.createElement('label'),time=doc.createElement('input');seekLabel.textContent='Animation time';time.type='range';time.name='appearanceAnimationTime';time.setAttribute('aria-label','Animation time');time.min='0';time.max='0';time.step='0.01';seekLabel.append(time);fieldset.append(seekLabel);const seekButton=button('Seek animation');
 const status=doc.createElement('p');status.setAttribute('role','status');section.append(status);anchor.append(section);
 let disposed=false,boundTicket=null,boundModel=null,bindingKey=null,paintedTime=null;
 const owned=t=>{try{return !disposed&&!!t&&isCurrent(t)===true;}catch{return false;}};
 const permitted=t=>owned(t)&&!doc.hidden&&!section.closest('[hidden],[inert]');
 const preferences=createPhysicsPreferences({storage,isCurrent:t=>t===boundTicket&&owned(t)&&readModel()===boundModel});
 const fill=values=>{for(const k of ['hair','collision','soft'])fields[k].checked=values[k];for(const k of ['hairIntensity','collisionIntensity','softIntensity']){fields[k].value=String(values[k]);fields[k].paint();}};
 const clear=()=>{boundTicket=null;boundModel=null;bindingKey=null;paintedTime=null;time.value='0';time.max='0';preferences.clear();fieldset.disabled=true;showSolver();animation.replaceChildren();fill(defaultPhysicsSettings());status.textContent='Motion controls need a current private appearance with a supported motion profile.';};
 const live=()=>{try{const next=capture();return permitted(next)&&permitted(boundTicket)&&readModel()===boundModel&&JSON.stringify(physicsPreferenceScope(next.scope))===bindingKey;}catch{return false;}};
 const switchSolver=value=>{
  if(!live()||!boundModel.adapter.selectSolver||!setSolver)return;
  try{
   if(!setSolver(value,boundTicket,boundModel)||!live())return;
  }catch{if(live())status.textContent='The physics solver could not be changed.';}
  finally{if(live()){lastSolverInfo='';showSolver();}}
 };
 solver.onchange=event=>{
  if(event?.isTrusted!==true||!live()){lastSolverInfo='';showSolver();return;}
  switchSolver(solver.value);
 };
 const applyValues=values=>{try{if(!live())return false;const checked=checkedPhysicsSettings(values);if(!checked)return false;const before=preferences.snapshot();if(!live()||setSettings(checked,boundTicket,boundModel)!==true||!live())return false;const result=preferences.update(checked,before.generation);if(!result.accepted||!live())return false;fill(result.values);showSolver();status.textContent=result.persistence==='saved'?'Physics settings saved for this appearance and device.':'Physics applied for this page. Browser preference storage is unavailable.';return true;}catch{if(live())status.textContent='Physics settings could not be applied. Saved values were retained.';return false;}};
 apply.onclick=event=>{if(event?.isTrusted!==true||!live())return;applyValues({hair:fields.hair.checked,hairIntensity:Number(fields.hairIntensity.value),collision:fields.collision.checked,collisionIntensity:Number(fields.collisionIntensity.value),soft:fields.soft.checked,softIntensity:Number(fields.softIntensity.value)});};
 reset.onclick=event=>{if(event?.isTrusted===true&&applyValues(defaultPhysicsSettings()))switchSolver('current');};
 const action=(fn,arg)=>event=>{if(event?.isTrusted!==true||!live())return;try{if(fn(arg?.(),boundTicket,boundModel)!==false&&live()){paintedTime=null;refresh();}}catch{if(live())status.textContent='This motion could not be confirmed. The current appearance is retained.';}};
 // Scope a small numeric choice to the same authenticated device and
 // exact model revision as physics. Never persist private motion names.
 const loopKey=()=>'lifestream.presentation-loop.v1/'+bindingKey;
 const chooseLoop=useDefault=>event=>{
  if(event?.isTrusted!==true||!live())return;
  const {loops,defaultLoopId}=boundModel.adapter;
  const id=useDefault?defaultLoopId:animation.value,index=loops.findIndex(x=>x.id===id);
  if(index<0)return;
  try{
   if(!playLoop(id,boundTicket,boundModel)||!live())return;
   animation.value=id;paintedTime=null;
   let saved=false;
   try{if(storage){storage.setItem(loopKey(),String(index));saved=true;}}catch{/* Session only. */}
   if(!live())return;
   status.textContent=saved?'Loop saved for this appearance on this device.':'Loop selected for this session.';
   refresh();
  }catch{if(live())status.textContent='The selected loop is unavailable.';}
 };
 play.onclick=chooseLoop(false);resetLoop.onclick=chooseLoop(true);stop.onclick=action(pause);
 const seekAction=event=>{if(event?.isTrusted!==true||!live())return;const value=String(time.value).trim(),seconds=Number(value),duration=boundModel.adapter.state?.duration;if(!value||!Number.isFinite(seconds)||!Number.isFinite(duration)||duration<0||seconds<0||seconds>duration){status.textContent='Choose a time within the current loop.';return;}action(seek,()=>seconds)(event);};
 time.oninput=seekAction;seekButton.onclick=seekAction;
 const refresh=()=>{
  let ticket,model;try{ticket=capture();model=readModel();}catch{clear();return false;}
  const scope=physicsPreferenceScope(ticket?.scope);if(!owned(ticket)||!scope||!model?.adapter||scope.packageId!==model.id||scope.packageDigest!==model.digest||scope.modelDigest!==model.manifest?.sourceVariant?.modelSha256||scope.profileDigest!==model.manifest?.physics?.profileSha256){clear();return false;}
  const key=JSON.stringify(scope);if(key!==bindingKey||model!==boundModel||!owned(boundTicket)){
   boundTicket=ticket;boundModel=model;bindingKey=key;paintedTime=null;const restored=preferences.bind(scope,ticket);if(!owned(boundTicket)||readModel()!==boundModel){clear();return false;}let restoredApplied=false;try{restoredApplied=setSettings(restored.values,ticket,model)===true;}catch{clear();return false;}if(!restoredApplied||!owned(boundTicket)||readModel()!==boundModel){clear();return false;}fill(restored.values);animation.replaceChildren();
   const {loops,defaultLoopId}=model.adapter;
   for(const loop of loops){
    const option=doc.createElement('option');option.value=loop.id;option.textContent=loop.label;animation.append(option);
   }
   let saved=null;
   try{saved=storage?.getItem(loopKey());}catch{/* Keep the authored default. */}
   const restart=typeof saved==='string'&&/^(0|[1-9][0-9]?)$/.test(saved)?loops[Number(saved)]:null;
   // Restore for the current renderer even when the settings panel is closed.
   // User actions still require a visible panel and a trusted event.
   if(restart&&restart.id!==model.adapter.state.loopId&&owned(ticket)&&readModel()===model)
    playLoop(restart.id,ticket,model);
   if(!owned(ticket)||readModel()!==model){clear();return false;}
   animation.value=model.adapter.state.loopId??defaultLoopId;
   status.textContent=restored.persistence==='unavailable'?'Saved physics values were unavailable; source defaults are active.':restored.revision>0?'Saved visual physics values restored for this appearance.':'Source physics defaults are active. Adjust values and Apply physics to save on this device.';
  }
  if(!owned(boundTicket)||readModel()!==boundModel){clear();return false;}fieldset.disabled=false;showSolver();const state=model.adapter.state;if(state&&Number.isFinite(state.duration)){time.max=String(state.duration);const n=Math.round(state.time*10)/10;if((state.playing!==false||paintedTime===null)&&n!==paintedTime){time.value=String(n);paintedTime=n;}}return true;
 };
 const values=()=>({hair:fields.hair.checked,hairIntensity:Number(fields.hairIntensity.value),collision:fields.collision.checked,collisionIntensity:Number(fields.collisionIntensity.value),soft:fields.soft.checked,softIntensity:Number(fields.softIntensity.value)});
 const draftOwner={id:'appearance-physics',destination:'appearance',scope:()=>owned(boundTicket)&&readModel()===boundModel?bindingKey:null,isDirty:()=>!!boundTicket&&JSON.stringify(values())!==JSON.stringify(preferences.snapshot().values),discard:()=>{if(!owned(boundTicket)||readModel()!==boundModel)return false;fill(preferences.snapshot().values);return true;},focus:()=>apply.focus?.()};
 clear();return {refresh,clear,draftOwner,dispose(){if(disposed)return;clear();disposed=true;section.remove();}};
}
