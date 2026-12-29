// One renderer lease per signed-in page. Recheck the cover and rendered card
// before reporting visibility, and the same scope again on every action.
function presented(section) {
  const card=section.querySelector('.a2ui-card');
  if(!card?.isConnected||card.closest('[inert],[hidden],[aria-hidden="true"]'))return false;
  for(let el=card;el;el=el.parentElement){
    const style=getComputedStyle(el);
    if(style.display==='none'||style.visibility!=='visible'||Number(style.opacity)===0||
       style.contentVisibility==='hidden')return false;
  }
  const box=card.getBoundingClientRect();
  const x=Math.max(box.left,0),y=Math.max(box.top,0);
  const right=Math.min(box.right,innerWidth),bottom=Math.min(box.bottom,innerHeight);
  return right>x&&bottom>y&&card.contains(document.elementFromPoint((x+right)/2,(y+bottom)/2));
}

function snapshot(value) {
  if(value?.version!==1||!Array.isArray(value.cards)||!Array.isArray(value.activeKeys))return;
  const active=new Set(value.activeKeys),offered=new Map();
  if(active.size!==value.activeKeys.length)return;
  for(const card of value.cards){
    if(typeof card?.key!=='string'||!active.has(card.key)||offered.has(card.key)||
       !['private','generic'].includes(card.disclosure)||typeof card.delivered!=='boolean')return;
    // The shared v1 notice is a single fixed text component. Never let
    // an item title or an action through just because its flag says generic.
    if(card.disclosure==='generic'){
      const nodes=card.surface?.[0]?.surfaceUpdate?.components;
      if(!Array.isArray(nodes)||nodes.length!==1||
         nodes[0]?.component?.Text?.text?.literalString!=='A personal reminder is ready')return;
    }
    offered.set(card.key,card);
  }
  return offered;
}

export function installReminderWall({before,api,session,capture,viewActive,render,act}) {
  const wall=document.createElement('section');
  wall.setAttribute('aria-label','Reminders');
  before.before(wall);
  const clientId=crypto.randomUUID(),cards=new Map();
  let polling=false,expires,priorOwner,generation=0,until=0,retired=false,suspended=false;
  function clear(){
    generation++;priorOwner=null;until=0;clearTimeout(expires);cards.clear();wall.replaceChildren();
  }
  const protectedView=()=>{
    const state=document.documentElement.dataset;
    return state.audienceProtected==='true'||state.audienceEnforced==='true'&&state.audienceProtected!=='false';
  };
  const visible=()=>{
    const active=session();
    return !retired&&!suspended&&!document.hidden&&viewActive()&&active?.reminderDisplay===true&&!active.ended&&
      !(active.reminderPrivateOnly&&protectedView())&&!wall.closest('[hidden],[inert]')&&!!wall.getClientRects().length;
  };
  const allowed=card=>card.disclosure==='private'?!protectedView():!session()?.reminderPrivateOnly;
  const observer=new MutationObserver(changes=>{
    // Also fence a request started with an empty wall. Repeated writes of
    // the same audience state should not disturb a currently visible card.
    if(changes.some(change=>change.oldValue!==(document.documentElement.dataset.audienceProtected??null)))clear();
  });
  observer.observe(document.documentElement,{attributes:true,attributeOldValue:true,attributeFilter:['data-audience-protected']});

  function remove(key){
    cards.get(key)?.remove();cards.delete(key);
  }
  function retain(offers){
    for(const [key,node] of cards){
      const offer=offers.get(key);
      if(!offer||offer.disclosure!==node.dataset.disclosure||!allowed(offer))remove(key);
    }
  }
  async function poll(){
    if(!visible()){if(cards.size)clear();return;}
    if(priorOwner&&!priorOwner.current())clear();
    if(polling)return;
    polling=true;
    const epoch=generation;
    try{
      const owner=capture();priorOwner=owner;
      const selected=()=>epoch===generation&&owner.current()&&visible();
      const current=()=>selected()&&performance.now()<until;
      const read=action=>api('/api/runtime/v1/reminder-display',{method:'POST',
        body:JSON.stringify({assistantId:owner.assistantId,clientId,...action})});
      const sent=performance.now(),result=await read();
      if(!selected()){if(epoch===generation)clear();return;}
      const offers=snapshot(result),lifetime=result?.leaseMs??5700;
      if(!offers||!Number.isFinite(lifetime)||lifetime<=0){clear();return;}
      until=sent+Math.min(5700,lifetime);
      const remaining=until-performance.now();
      if(remaining<=0){clear();return;}
      clearTimeout(expires);expires=setTimeout(clear,remaining);
      retain(offers);
      const pending=[];
      for(const card of offers.values()){
        if(!current())return;
        if(!allowed(card))continue;
        const {key,disclosure}=card;
        let section=cards.get(key);
        if(!section){
          section=document.createElement('article');
          section.dataset.disclosure=disclosure;
          const bound=()=>current()&&cards.get(key)===section&&allowed(card);
          if(!render(section,card.surface,(name,item,revision)=>{
            if(!bound()||disclosure!=='private')return;
            return Promise.resolve(act(card.surface,name,item,revision,clientId))
              .finally(()=>{if(bound())void poll();});
          }))continue;
          if(disclosure==='private'){
            const dismiss=document.createElement('button');
            dismiss.type='button';dismiss.textContent='Dismiss';
            dismiss.onclick=async()=>{
              if(!bound()||dismiss.disabled)return;
              dismiss.disabled=true;
              try{
                const update=await read({dismiss:key});
                if(!bound())return;
                const still=snapshot(update);
                if(!still)clear();else retain(still);
              }catch{if(bound())dismiss.disabled=false;}
            };
            section.append(dismiss);
          }
          cards.set(key,section);wall.append(section);
        }
        if(section.getAttribute('aria-busy')!=='true'){
          for(const button of section.querySelectorAll('button'))button.disabled=!card.delivered;
        }
        if(!card.delivered)pending.push({card,section});
      }
      // Paint the set once. An offscreen row must not delay or acknowledge
      // the next one. It can earn its own receipt on a later visible poll.
      if(!pending.length)return;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      for(const {card,section} of pending){
        if(!current())return;
        if(!allowed(card)||cards.get(card.key)!==section||!presented(section))continue;
        const receipt=await read({shown:card.key});
        if(!current())return;
        const fresh=snapshot(receipt);
        if(!fresh){clear();return;}
        retain(fresh);
        if(cards.get(card.key)!==section)continue;
        if(!fresh.get(card.key)?.delivered){remove(card.key);continue;}
        for(const button of section.querySelectorAll('button'))button.disabled=false;
      }
    }catch{if(epoch===generation)clear();}finally{polling=false;}
  }
  const timer=setInterval(()=>void poll(),1500);
  for(const event of ['lifestream-audience','lifestream-auth','lifestream-assistant','lifestream-session-context','hashchange'])window.addEventListener(event,clear);
  document.addEventListener('visibilitychange',clear);
  window.addEventListener('pagehide',event=>{
    clear();
    if(event.persisted){suspended=true;return;}
    retired=true;observer.disconnect();clearInterval(timer);
  });
  window.addEventListener('pageshow',event=>{
    if(!retired&&event.persisted&&suspended){suspended=false;clear();}
  });
  return clear;
}
