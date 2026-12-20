import {installCtLiveView} from './ct-game-live-view.js';
/** Play is the user's run-scoped game consent. The existing authenticated
 * context transport remains the only request path; mount/polls grant nothing. */
export function installCtGameControl({anchor,request,current=()=>true,document:doc=document}){
 const root=doc.createElement('section');root.setAttribute('aria-label','Chrono Trigger');
 const title=doc.createElement('h2');title.textContent='Chrono Trigger';
 const play=doc.createElement('button');play.type='button';play.textContent='Play Chrono Trigger';play.disabled=true;
 const stop=doc.createElement('button');stop.type='button';stop.textContent='Stop';stop.disabled=true;
 const frameImage=doc.createElement('img');frameImage.alt='Current owned Chrono Trigger game frame';frameImage.hidden=true;frameImage.setAttribute('style','max-width:100%;image-rendering:pixelated');
 const status=doc.createElement('p');status.setAttribute('role','status');status.textContent='Checking Chrono Trigger…';
 const errorStatus=doc.createElement('p');errorStatus.setAttribute('role','alert');errorStatus.hidden=true;
 const activity=doc.createElement('details'),activityTitle=doc.createElement('summary'),activityPhase=doc.createElement('p'),activityList=doc.createElement('ol');activity.className='ct-activity-feed';activity.setAttribute('aria-label','Decision feed');activity.setAttribute('aria-live','polite');activityTitle.textContent='Decision feed';activity.hidden=true;activity.append(activityTitle,activityPhase,activityList);
 const details=doc.createElement('details'),summary=doc.createElement('summary'),diagnostics=doc.createElement('pre');summary.textContent='Connection details';diagnostics.setAttribute('aria-label','CT request diagnostics');details.append(summary,diagnostics);
 root.append(title,play,stop,frameImage,status,errorStatus,activity,details);anchor.append(root);
 let disposed=false,busy=false,revision=0,timer,pendingStatus=null,pendingPlay=null,lastImage=null,failedAction=null,feedKey=null,liveView=null;
 const clearError=()=>{errorStatus.hidden=true;errorStatus.textContent='';failedAction=null;};
 const owner=new AbortController(),rows=[];
 const diagnostic=(action,outcome,error)=>{const http=Number.isInteger(error?.status)&&error.status>=100&&error.status<=599?' HTTP '+error.status:'';rows.push(new Date().toISOString()+' '+action.toUpperCase()+' '+outcome+http);if(rows.length>12)rows.shift();diagnostics.textContent=rows.join('\n');};
 const dispose=()=>{if(disposed)return;disposed=true;liveView?.dispose();owner.abort();pendingStatus?.abort();pendingPlay?.abort();clearInterval(timer);play.disabled=stop.disabled=true;frameImage.src='';root.remove();};
 const live=()=>{if(disposed)return false;try{if(current()===true)return true;}catch{}dispose();return false;};
 liveView=installCtLiveView({request,current:live,document:doc,onFrame:()=>{frameImage.hidden=true;}});root.append(liveView.root);
 const renderActivity=feed=>{
  if(!feed||typeof feed.runId!=='string'||!/^[a-f0-9-]{36}$/.test(feed.runId)||!Array.isArray(feed.entries)||feed.entries.length>32||typeof feed.message!=='string'||feed.message.length>100){activity.hidden=true;activityList.textContent='';feedKey=null;return;}
  activity.hidden=false;if(activityPhase.textContent!==feed.message)activityPhase.textContent=feed.message;
  const entries=feed.entries.filter(entry=>entry&&['decision','outcome'].includes(entry.kind)&&Number.isSafeInteger(entry.sequence)&&typeof entry.message==='string'&&entry.message.length<=512),next=feed.runId+':'+entries.map(entry=>entry.sequence).join(',');
  if(feedKey===next)return;feedKey=next;activityList.textContent='';
  for(const entry of entries){const item=doc.createElement('li');item.textContent=(typeof entry.decisionId==='string'?'Decision '+entry.decisionId+': ':'')+entry.message;for(const [key,label]of [['explanation','Model explanation'],['expected','Expected'],['uncertainty','Uncertainty']])if(typeof entry[key]==='string'&&entry[key].length&&entry[key].length<=240)item.textContent+='\n'+label+': '+entry[key];activityList.append(item);}
 };
 const render=value=>{
  if(!live())return;
  const bootstrap=value.phase==='bootstrap'&&value.state==='awaitingSession',active=value.preparing===true||value.started===true&&value.state!=='stopped';
  play.disabled=busy||!(bootstrap||value.readyForPlay===true);stop.disabled=!active;
  if(value.startBudget?.available===false)status.textContent=value.startBudget.nextEligibleAt?'The CT start budget is exhausted. Next eligible start: '+new Date(value.startBudget.nextEligibleAt).toLocaleString()+'.':'The CT start budget is unavailable.';
  else if(value.contextReady===false||value.state==='contextRequired')status.textContent='Open your current private conversation to play Chrono Trigger.';
  else if(value.state==='stopped')status.textContent=value.cleanupConfirmed===false?'Stopping Chrono Trigger…':'Chrono Trigger stopped.';
  else if(active)status.textContent=value.currentFrame?'Playing Chrono Trigger.':'Starting Chrono Trigger…';
  else status.textContent='Ready to play Chrono Trigger.';
  renderActivity(value.contextReady===true?value.activityFeed:null);
  liveView.sync(value.liveMedia,value.contextReady===true&&active&&value.started===true);
  const frame=value.currentFrame;frameImage.alt=active?'Latest Chrono Trigger planning snapshot':'Last Chrono Trigger planning snapshot';
  if(frame&&/^[a-f0-9]{64}$/.test(frame.sha256)&&typeof frame.pngBase64==='string'&&frame.pngBase64.startsWith('iVBORw0KGgo')&&frame.pngBase64.length<=2800000){if(lastImage!==frame.sha256){frameImage.src='data:image/png;base64,'+frame.pngBase64;lastImage=frame.sha256;}frameImage.hidden=liveView.hasFrame;}
  else{frameImage.hidden=true;frameImage.src='';lastImage=null;}
 };
 const failure=error=>({game_session_context_required:'Open your current private conversation before playing.',game_start_budget_exhausted:'The current CT start budget is exhausted.',game_run_cleanup_required:'The previous game session is still closing.',game_run_settlement_required:'The previous game result is still being settled.',game_vision_unavailable:'The game image service is unavailable.',game_play_cancelled:'Play was cancelled.'}[error?.code]??error?.message??'The game request outcome is unconfirmed. Check its current status.');
 const call=async(action)=>{
  if(!live())return;
  if(busy){if(pendingStatus&&action!=='status'){pendingStatus.abort();pendingStatus=null;}else if(action!=='stop')return;}
  if(action==='stop')pendingPlay?.abort();
  const ticket=++revision,poll=action==='status'?new AbortController():null,playing=action==='play'?new AbortController():null;
  if(poll)pendingStatus=poll;if(playing)pendingPlay=playing;busy=true;
  if(!poll){play.disabled=true;clearError();if(playing){renderActivity(null);stop.disabled=false;frameImage.src='';frameImage.hidden=true;lastImage=null;status.textContent='Starting Chrono Trigger…';}else stop.disabled=true;}
  diagnostic(action,'REQUESTED');
  try{
   const signal=AbortSignal.any([owner.signal,...(poll?[poll.signal]:[]),...(playing?[playing.signal]:[])]);
   const value=await request('/api/runtime/v1/game-session/'+action,{},true,{signal});
   if(ticket!==revision||poll?.signal.aborted||playing?.signal.aborted||!live())return;
   busy=false;diagnostic(action,'SUCCEEDED');
   const playConfirmed=value.preparing===true||value.started===true&&value.state!=='stopped',stopConfirmed=value.state==='stopped'&&value.cleanupConfirmed===true;
   if(!poll||failedAction==='status'||failedAction==='play'&&playConfirmed||failedAction==='stop'&&stopConfirmed)clearError();
   render(value);
  }catch(error){
   if(ticket!==revision||poll?.signal.aborted||playing?.signal.aborted||!live())return;
   busy=false;diagnostic(action,'FAILED',error);if(!poll||!errorStatus.textContent){errorStatus.textContent=failure(error);errorStatus.hidden=false;failedAction=action;}
  }finally{if(pendingStatus===poll)pendingStatus=null;if(pendingPlay===playing)pendingPlay=null;}
 };
 play.addEventListener('click',()=>call('play'));stop.addEventListener('click',()=>call('stop'));
 if(live()){void call('status');if(!disposed)timer=setInterval(()=>void call('status'),1000);}
 return {root,play,start:play,stop,status,errorStatus,frameImage,activity,dispose};
}
