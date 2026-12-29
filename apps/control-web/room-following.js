// The panel can renew only the short lease explicitly started in this view.
// Reopening the page never resumes a stopped or expired move.
export function roomPanel({anchor,api,identity,permitted,scope}){
 const box=document.createElement('section');
 box.dataset.roomPanel='';box.setAttribute('aria-label','Room following');box.hidden=true;
 anchor.append(box);
 const el=(name,text)=>{const node=document.createElement(name);if(text)node.textContent=text;return node;};
 const status=el('p');status.setAttribute('role','status');
 let epoch=0,lease=null,poll;
 const path=()=>'/api/runtime/v1/room-following?'+new URLSearchParams(scope());
 const write=(url,body)=>api(url,{method:'POST',body:JSON.stringify(body)});
 const clear=(withdraw=true)=>{
  ++epoch;clearTimeout(poll);
  const previous=lease;lease=null;
  box.hidden=true;box.replaceChildren();status.textContent='';
  if(withdraw&&previous&&previous.identity===identity())
   void write(previous.url,{operation:'withdraw',leaseId:previous.id}).catch(()=>{});
 };
 const valid=(key,ticket)=>ticket===epoch&&anchor.isConnected&&permitted()&&key===identity();
 const button=(name,action,kind='secondary')=>{
  const node=el('button',name);
  node.type='button';node.className=kind;node.onclick=action;return node;
 };
 const refreshButton=()=>{
  const node=button('Refresh rooms',()=>void refresh());
  node.dataset.roomRefresh='';return node;
 };
 const message=value=>{
  if(value.receiving)return 'Waiting for a reviewed move until '+new Date(value.receiving.expiresAt).toLocaleTimeString()+'. Keep this screen open and private.';
  switch(value.stage){
   case 'review':return 'Review the destination and the conversation before you allow a move.';
   case 'awaitingSource':return 'Waiting for current, unambiguous evidence in this room.';
   case 'atSource':return 'Current room confirmed. Waiting for a change.';
   case 'dwelling':return 'Waiting to confirm that the new location is stable.';
   case 'ready':return 'Checking both rooms and the latest location.';
   default:return 'Following is off. Both devices must stay open, idle and private.';
  }
 };
 const lost=()=>{
  clear(false);box.hidden=false;
  box.append(el('h3','Room following'),status,refreshButton());
  status.textContent='The room selection ended or changed. Refresh endpoints and receipts to check where to continue.';
 };
 function maintain(ticket){
  clearTimeout(poll);
  if(!lease)return;
  const owner=lease;
  poll=setTimeout(async()=>{
   if(!valid(owner.identity,ticket)){if(ticket===epoch)clear();return;}
   try{
    const value=await write(owner.url,{operation:'keep',leaseId:owner.id});
    if(!valid(owner.identity,ticket))return;
    if((value.receiving?.readinessId??value.review?.transferId)!==owner.id){lost();return;}
    const caption=message(value);
    if(status.textContent!==caption)status.textContent=caption;
    maintain(ticket);
   }catch{if(valid(owner.identity,ticket))lost();}
  },1300);
 }
 function render(value){
  box.hidden=false;box.replaceChildren(el('h3','Room following'),status);
  if(!value.available){
   status.textContent='Automatic moves are unavailable here. You can still review a manual move above.';
   return;
  }
  const {rules,person,label,review,receiving,destinations}=value;
  status.textContent=message(value);
  box.append(el('p',person+' · '+label));
  const score=rules.minimumConfidence===null?'Only readings without a score are eligible.':
    'Minimum confidence when scored is '+Number((rules.minimumConfidence*100).toFixed(2))+'%.';
  box.append(el('p','Stay in this room for '+rules.hysteresisMs/1000+' seconds and in the receiving room for '+
    rules.dwellMs/1000+' seconds. Readings expire after '+rules.maxAgeMs/1000+' seconds or sooner. Allow '+
    rules.cooldownMs/1000+' seconds between moves. '+score));
  const actions=el('div');actions.className='actions';
  if(!lease&&(review||receiving))status.textContent='An earlier selection may still be open. Stop it before choosing again.';
  if(review){
   box.append(el('p','Move '+review.dialogueEntries+' recent conversation entries from '+label+' to '+review.destination.label+
     ' once before '+new Date(review.expiresAt).toLocaleTimeString()+'. The source conversation will end. '+
     'Dialogue keeps its original expiry. Playback, microphone access and permissions stay separate.'));
   if(!value.enabled&&lease)actions.append(button('Allow one automatic move',
     ()=>void refresh({operation:'enable',transferId:review.transferId}),''));
  }
  if(review||receiving){
   actions.append(button('Stop following',()=>void refresh({operation:'withdraw',leaseId:review?.transferId??receiving.readinessId})));
  }else{
   actions.append(refreshButton());
   if(value.canReceive)actions.append(button('Receive one automatic move',()=>void refresh({operation:'receive'})));
   if(destinations.length){
    const field=el('label','Receiving room');
    const list=el('select');list.append(new Option('Choose a room',''));
    for(const d of destinations){
     const name=destinations.filter(row=>row.label===d.label).length>1?d.label+' · '+d.endpointId.slice(0,8):d.label;
     list.add(new Option(name,d.readinessId));
    }
    field.append(list);box.append(field);
    const reviewButton=button('Review automatic move',()=>void refresh({operation:'review',readinessId:list.value}),'');
    reviewButton.disabled=true;list.onchange=()=>{reviewButton.disabled=!list.value;};
    actions.append(reviewButton);
   }
  }
  box.append(actions);
 }
 async function refresh(body){
  if(!permitted()||!scope()||!anchor.isConnected){clear();return;}
  const ticket=++epoch,key=identity(),url=path();
  clearTimeout(poll);
  for(const n of box.querySelectorAll('button,select'))n.disabled=true;
  try{
   const value=body?await write(url,body):await api(url);
   const id=value.receiving?.readinessId??value.review?.transferId;
   if(!valid(key,ticket)){
    if(id&&body&&identity()===key&&lease?.id!==id)
     void write(url,{operation:'withdraw',leaseId:id}).catch(()=>{});
    return;
   }
   if(body?.operation==='withdraw'){lease=null;await refresh();return;}
   if(!id)lease=null;
   else if(body||lease?.id===id)lease={url,id,identity:key};
   render(value);
   maintain(ticket);
  }catch{if(valid(key,ticket))lost();}
 }
 return {refresh,clear};
}
