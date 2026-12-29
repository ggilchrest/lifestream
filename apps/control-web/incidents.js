const base='/api/runtime/v1/incidents';
const hidden='Incident evidence hidden.';
const changed='Current access or evidence changed. Refresh incidents to review again.';
function text(tag,value){
 const element=document.createElement(tag);
 if(value)element.textContent=value;
 return element;
}
async function controlMedia(path,options){
 const response=await fetch(path,{...options,cache:'no-store'});
 if(!response.ok)throw Error(changed);
 return response.blob();
}
async function checkedImageOrVideo(blob,expected){
 if(!expected||!(blob instanceof Blob)||blob.size!==expected.bytes||blob.size<1||blob.size>67108864||
    blob.type!==expected.mime||!['image/jpeg','image/png','video/mp4','video/webm'].includes(blob.type))throw Error(changed);
 const bytes=new Uint8Array(await blob.arrayBuffer());
 try{
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  if(Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')!==expected.sha256)throw Error(changed);
 }finally{bytes.fill(0);}
}

// Shared by Control and Daily. The embedding surface owns its own request
// transport, navigation and lifetime. This owner never stores media on disk.
export function installIncidentReview({anchor,api,context,embedded,readMedia=controlMedia,
 listen=(node,...args)=>node.addEventListener(...args),
 onRoute=()=>location.hash==='#conversation'}){
 const section=document.createElement('section');
 section.className='room-incidents';section.setAttribute('aria-label','Incident evidence');
 section.innerHTML='<h3>Incident evidence</h3><p>Review retained evidence in a private session. No recording starts here.</p><div class="actions"><button type="button" data-incidents-refresh>Refresh incidents</button><button type="button" class="secondary" data-incidents-hide>Hide incident evidence</button></div><p role="status">Incident review has not been requested.</p><div data-incidents-list></div>';
 anchor.append(section);
 const list=section.querySelector('[data-incidents-list]'),status=section.querySelector('[role="status"]');
 const group=section.closest('details');
 let current=null,disposed=false;
 function clear(message=hidden){
  const old=current;current=null;
  if(old){
   clearTimeout(old.stop);clearTimeout(old.check);old.controller.abort();
   for(const release of old.media)release();
   old.media.clear();
  }
  list.replaceChildren();status.textContent=typeof message==='string'?message:hidden;
 }
 function identity(){
  try{
   if(disposed||document.hidden||document.documentElement.dataset.audienceProtected==='true'||
      group&&!group.open||!section.isConnected||embedded&&!embedded.current()||!onRoute())return null;
   const subject=context(),session=window.lifestreamAuth?.session;
   if(!subject?.assistantId||!session)return null;
   return JSON.stringify([subject.assistantId,subject.relationship?.relationshipId,subject.relationship?.revision,subject.relationship?.status,session.principalId,session.sessionId]);
  }catch{return null;}
 }
 function valid(view){
  if(view!==current)return false;
  if(identity()!==view.identity||performance.now()>=view.until||Date.now()>=view.wallUntil){
   clear(changed);return false;
  }
  return true;
 }
 function arm(view,started,wall,ms){
  if(!valid(view)||!Number.isSafeInteger(ms)||ms<1||ms>2500)throw Error(changed);
  if(view.checked>started)return;
  view.checked=started;
  view.until=started+ms;view.wallUntil=wall+ms;
  if(!valid(view))return;
  clearTimeout(view.stop);clearTimeout(view.check);
  const remaining=Math.min(view.until-performance.now(),view.wallUntil-Date.now());
  view.stop=setTimeout(()=>{if(view===current)clear(changed);},remaining);
  if(remaining>300)view.check=setTimeout(()=>void verify(view),Math.min(remaining/2,1000));
 }
 async function verify(view){
  if(!valid(view))return false;
  const started=performance.now(),wall=Date.now();
  try{
   const fresh=await api(base+'/current?'+view.params,{headers:view.headers,signal:view.controller.signal,cache:'no-store'});
   if(fresh.current!==true)throw Error(changed);
   arm(view,started,wall,fresh.validForMs);
   return valid(view);
  }catch{
   if(view===current)clear(changed);
   return false;
  }
 }
 function attachMedia(view,item,card){
  const review=text('button','Review retained media'),close=text('button','Close retained media');
  const display=text('div'),message=text('p'),controls=text('div');
  message.setAttribute('role','status');
  controls.className='actions';close.className='secondary';
  close.type=review.type='button';
  let url,download;
  function dispose(){
   download?.abort();download=null;
   for(const el of display.querySelectorAll('img,video')){
    el.pause?.();el.removeAttribute('src');el.load?.();
   }
   if(url)URL.revokeObjectURL(url);
   url=null;display.replaceChildren();review.disabled=false;
  }
  view.media.add(dispose);
  review.onclick=async()=>{
   if(!valid(view))return;
   dispose();
   const pending=download=new AbortController();
   review.disabled=true;message.textContent='Checking retained evidence…';
   try{
    const params=new URLSearchParams(view.params);params.set('evidenceRef',item.evidenceRef);
    const blob=await readMedia(base+'/media?'+params,{signal:pending.signal,headers:view.headers});
    if(pending.signal.aborted||!valid(view))return;
    await checkedImageOrVideo(blob,item.media);
    if(pending.signal.aborted||!await verify(view)||pending.signal.aborted||!valid(view))return;
    const media=text(blob.type.startsWith('video/')?'video':'img');
    if(media.tagName==='VIDEO'){media.controls=true;media.preload='metadata';}
    else media.alt=view.replay?'Simulated incident evidence':'Retained incident evidence';
    media.onerror=()=>{
     if(!pending.signal.aborted&&valid(view)){
      dispose();message.textContent='The retained media could not be displayed.';
     }
    };
    url=URL.createObjectURL(blob);media.src=url;display.append(media);message.textContent='Retained media loaded.';
   }catch{
    if(!pending.signal.aborted&&view===current)clear(changed);
   }finally{
    if(!pending.signal.aborted&&valid(view))review.disabled=false;
   }
  };
  close.onclick=()=>{dispose();message.textContent='Media closed.';};
  controls.append(review,close);card.append(controls,message,display);
 }
 function cardFor(view,item){
  const card=text('article');card.className='card';
  card.append(text('h4',item.eventClass+' · '+item.state),text('p',item.summary),
   text('p','Zone '+item.zoneRef+' · '+new Date(item.occurredAt).toLocaleString()),
   text('p','Requested '+item.windowStart+' — '+item.windowEnd),
   text('p','Expires '+new Date(item.expiresAt).toLocaleString()),text('p',item.evidenceRef),
   text('p',item.limitations.join(' ')));
  if(item.media){
   const still=item.media.mime.startsWith('image/');
   card.append(text('p',still?'Still image taken '+item.media.actualStart:'Actual coverage '+item.media.actualStart+' — '+item.media.actualEnd));
  }
  if(item.state==='ready'&&item.media){
   if(view.allowed)attachMedia(view,item,card);
   else card.append(text('p','You can review the details. Media permission is required for playback.'));
  }
  return card;
 }
 async function render(){
  clear();
  const owner=identity();
  if(!owner){status.textContent='Sign in and choose an Assistant on a private display.';return;}
  const params=new URLSearchParams({assistantId:JSON.parse(owner)[0]});
  const view=current={identity:owner,params,controller:new AbortController(),media:new Set(),
   checked:-1,until:Infinity,wallUntil:Infinity};
  status.textContent='Loading incident evidence…';
  try{
   const result=await api(base+'?'+params+'&review=current',{signal:view.controller.signal,cache:'no-store'});
   if(!valid(view))return;
   const {review,incidents,replay}=result;
   if(!Array.isArray(incidents)||!review||typeof review.mediaAllowed!=='boolean'||
      !/^[a-f0-9-]{36}$/.test(review.revision))throw Error(changed);
   view.headers={'x-lifestream-incident-review':review.revision};view.allowed=review.mediaAllowed;view.replay=replay;
   if(!await verify(view)||!valid(view))return;
   status.textContent=(replay?'SIMULATED incident replay · ':'')+(incidents.length?incidents.length+' record(s).':'No retained incidents.');
   for(const item of incidents)list.append(cardFor(view,item));
  }catch(error){
   if(view===current)clear(error.status===403?'Incident review requires a private owner session.':
    'Incident access is unavailable. Check the connected source and refresh.');
  }
 }
 section.querySelector('[data-incidents-refresh]').onclick=render;
 section.querySelector('[data-incidents-hide]').onclick=()=>clear();
 for(const event of ['lifestream-user-context','lifestream-auth','lifestream-assistant',
   'lifestream-session-context','lifestream-audience','blur','pagehide'])listen(window,event,()=>clear());
 listen(window,'lifestream-relationship',()=>{if(current&&current.identity!==identity())clear();});
 listen(document,'visibilitychange',()=>{if(document.hidden)clear();});
 const groupChanges=group?new MutationObserver(()=>{if(!group.open)clear();}):null;
 if(group)groupChanges.observe(group,{attributes:true,attributeFilter:['open']});
 for(const event of ['hashchange','lifestream-navigation'])listen(window,event,()=>{if(!onRoute())clear();});
 const dispose=()=>{disposed=true;groupChanges?.disconnect();clear();};
 embedded?.signal?.addEventListener('abort',dispose,{once:true});
 return {dispose,clear};
}
