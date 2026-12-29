// One private observation at a time. Only opaque review keys return to the
// server. Neither the screen text nor a browser-selected identity is sent.
export function installObservationReview({anchor,camera,visible}){
 const profile='lifestream.conversational-vision.subject.v1';
 const open=document.createElement('button');
 open.type='button';open.textContent='Review observation';open.hidden=true;
 anchor.querySelector('.camera-actions').prepend(open);
 const panel=document.createElement('div');
 panel.className='camera-review';panel.hidden=true;
 panel.innerHTML='<p role="status"></p><p data-basis></p><div class="camera-actions"><button type="button" data-confirm>This observation is about me</button><button type="button" data-dismiss>Dismiss</button></div>';
 anchor.append(panel);
 const status=panel.querySelector('[role=status]'),basis=panel.querySelector('[data-basis]');
 const confirm=panel.querySelector('[data-confirm]'),dismiss=panel.querySelector('[data-dismiss]');
 let held=null;
 const current=entry=>held===entry&&camera.live(entry.lease)&&camera.current(entry.lease.scope,entry.lease.generation)&&visible()&&performance.now()<entry.until;
 const clear=(resume=true)=>{
  const prior=held;held=null;
  if(prior){
   clearTimeout(prior.timer);prior.abort.abort();
   if(resume&&camera.lease===prior.lease&&visible())try{prior.resume?.();}catch{void camera.stop('Camera stopped. Check the source before enabling again.');}
  }
  status.textContent='';basis.textContent='';panel.hidden=true;confirm.hidden=true;
  open.hidden=camera.reviewed?.subjectReview!==true||!camera.snapshot.captureActive||!camera.snapshot.currentObservationUsable;
 };
 const settle=(entry,message)=>{
  if(held!==entry)return;
  clear();
  if(!visible()||!camera.snapshot.captureActive)return;
  panel.hidden=false;status.textContent=message;
  dismiss.focus();
 };
 const request=(entry,body)=>camera.post(entry.lease.scope,'subject',body,{signal:entry.abort.signal});
 open.onclick=async()=>{
  if(held||!camera.snapshot.currentObservationUsable||!camera.live(camera.lease)||camera.renewing||!visible())return;
  const entry=held={lease:camera.lease,abort:new AbortController(),until:performance.now()+6000};
  open.hidden=true;panel.hidden=false;confirm.hidden=true;status.textContent='Checking the current observation…';basis.textContent='';dismiss.focus();
  try{
   entry.resume=camera.running.pauseForReview();
   entry.timer=setTimeout(()=>settle(entry,'The observation expired. Nothing was confirmed.'),6000);
   const value=await request(entry,{operation:'review'});
   if(!current(entry)){if(held===entry)clear();return;}
   if(value.profile!==profile||value.status!=='review'||typeof value.description!=='string'||!value.description.trim()||
      value.description.length>2000||typeof value.reviewId!=='string'||typeof value.observationId!=='string'||
      !Number.isSafeInteger(value.sourceRevision)||value.sourceRevision<1)return settle(entry,'No observation needs confirmation. Camera access and visual memory have separate settings.');
   const remaining=Math.min(entry.until-performance.now(),Date.parse(value.expiresAt)-Date.now());
   if(!Number.isFinite(remaining)||remaining<=0)return settle(entry,'The observation expired. Nothing was confirmed.');
   entry.until=performance.now()+remaining;
   clearTimeout(entry.timer);
   entry.timer=setTimeout(()=>settle(entry,'The observation expired. Nothing was confirmed.'),remaining);
   entry.key={reviewId:value.reviewId,observationId:value.observationId,sourceRevision:value.sourceRevision};
   status.textContent=value.description;
   basis.textContent='This is a model interpretation. Confirm only if it describes you. Your visual memory settings apply to this observation.';
   confirm.hidden=false;confirm.disabled=false;confirm.focus();
  }catch{settle(entry,'The observation is no longer available.');}
 };
 confirm.onclick=async()=>{
  const entry=held;
  if(!entry||!entry.key||entry.submitting)return;
  if(!current(entry))return clear();
  entry.submitting=true;confirm.disabled=true;
  status.textContent='Checking this confirmation…';basis.textContent='';
  clearTimeout(entry.timer);
  entry.timer=setTimeout(()=>settle(entry,'The result is unknown. Check visual memory before trying again.'),Math.max(1,entry.until-performance.now()));
  try{
   const result=await request(entry,{operation:'confirm',...entry.key});
   if(!current(entry)){if(held===entry)clear();return;}
   if(result.profile!==profile||result.status!=='queued')return settle(entry,'This observation is no longer current.');
   clearTimeout(entry.timer);
   confirm.hidden=true;
   status.textContent='Confirmation received. Memory processing is pending.';
   entry.timer=setTimeout(()=>settle(entry,'Confirmation received. Check visual memory for the result.'),Math.max(1,Math.min(750,entry.until-performance.now())));
  }catch{settle(entry,'The result is unknown. Check visual memory before trying again.');}
 };
 dismiss.onclick=()=>{clear();anchor.querySelector('[data-stop]')?.focus();};
 return {paint(value){
  if(!value.captureActive||held&&held.lease!==camera.lease)clear(false);
  open.hidden=camera.reviewed?.subjectReview!==true||!!held||!value.captureActive||!value.currentObservationUsable||!!camera.renewing;
  if(held)anchor.querySelector('[data-state]').textContent='New uploads paused during review.';
 }};
}
