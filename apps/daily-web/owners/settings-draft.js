// Session-local navigation protection. Form owners retain their data, authority,
// draft-save semantics and scope invalidation; this coordinator stores no edits.
let singleton;
let dialogSequence=0;

export function getSettingsDraftCoordinator(options) {
  return singleton??=createSettingsDraftCoordinator(options);
}

export function createSettingsDraftCoordinator({document:doc=globalThis.document,window:win=globalThis.window}={}) {
  const owners=new Map();
  let active=null,disposed=false;
  const scopeOf=owner=>{
    try{
      const scope=owner.scope();
      if(scope===null||scope===undefined)return null;
      return typeof scope==='string'?scope:JSON.stringify(scope)??null;
    }catch{return null;}
  };
  const current=request=>active===request&&!request.controller.signal.aborted&&request.owners.every(({owner,scope})=>owners.get(owner.id)===owner&&scope!==null&&scopeOf(owner)===scope);
  const safeCancel=request=>{try{request.cancel?.();}catch{/* Cancellation must still release modal isolation. */}};
  const visible=element=>element?.isConnected!==false&&!element?.disabled&&!element?.closest?.('[hidden],[inert]')&&(element?.getClientRects?.().length??1)>0;
  const finish=(request,accepted,{restoreFocus=false}={})=>{
    if(active!==request)return;
    active=null;request.controller.abort();
    request.dialog?.remove();request.releaseIsolation?.();
    if(!accepted)safeCancel(request);
    if(restoreFocus){
      const entry=request.owners.find(({owner,scope})=>owners.get(owner.id)===owner&&scopeOf(owner)===scope);
      try{if(entry)entry.owner.focus();else if(visible(request.opener))request.opener.focus({preventScroll:true});}catch{/* A removed control cannot strand navigation cancellation. */}
    }
    if(accepted){
      try{request.proceed();request.resolve(true);}catch(error){request.reject(error);}
    }else request.resolve(false);
  };
  const dismiss=request=>finish(request,false,{restoreFocus:true});
  const updateScope=()=>{if(active&&!current(active))finish(active,false);};
  const events=['lifestream-auth','lifestream-assistant','lifestream-relationship','lifestream-effective-subject','lifestream-session-context'];
  for(const name of events)win?.addEventListener(name,updateScope);

  const prompt=request=>{
    const dialog=doc.createElement('dialog'),title=doc.createElement('h2'),description=doc.createElement('p'),status=doc.createElement('p'),actions=doc.createElement('div');
    request.dialog=dialog;dialog.className='settings-draft-dialog';dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');
    title.id=`settings-draft-title-${++dialogSequence}`;title.textContent='Unsaved settings';dialog.setAttribute('aria-labelledby',title.id);
    description.id=`settings-draft-description-${dialogSequence}`;description.textContent='Save an inactive draft where supported, discard your edits, or keep editing. Saving does not activate settings.';dialog.setAttribute('aria-describedby',description.id);
    status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    const button=(action,label)=>{const element=doc.createElement('button');element.type='button';element.dataset.settingsDraftAction=action;element.textContent=label;actions.append(element);return element;};
    const keep=button('keep','Keep editing'),preserve=request.owners.every(({owner})=>typeof owner.preserve==='function')?button('preserve','Keep draft in this session'):null,save=request.owners.every(({owner})=>typeof owner.save==='function')?button('save','Save draft'):null,discard=button('discard','Discard edits');
    if(preserve){title.textContent='Unsent draft';description.textContent='Keep this draft in memory for this session, discard it, or keep editing. Keeping it does not send it or save it to persistent browser storage.';}
    else if(!save)description.textContent='Some edits must be saved in their own form. Discard your edits or keep editing; navigation never activates settings.';
    dialog.append(title,description,status,actions);doc.body.append(dialog);
    const isolation=new Map();
    for(const sibling of doc.body.children){if(sibling!==dialog){isolation.set(sibling,sibling.inert);sibling.inert=true;}}
    request.releaseIsolation=()=>{for(const [element,inert] of isolation)element.inert=inert;};
    // Native dialog provides the platform modal surface; the fallback also keeps
    // background content inert and keyboard focus within these same controls.
    try{if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');}catch{dialog.setAttribute('open','');}
    const controls=()=>[keep,preserve,save,discard].filter(element=>element&&!element.disabled);
    const setPending=value=>{request.pending=value;if(preserve)preserve.disabled=value;if(save)save.disabled=value;discard.disabled=value;dialog.setAttribute('aria-busy',String(value));};
    const operation=async kind=>{
      if(!current(request)){finish(request,false);return;}
      if(request.pending)return;
      setPending(true);status.textContent=kind==='preserve'?'Keeping draft in this session…':kind==='save'?'Saving inactive draft…':'Discarding local edits…';
      const context={signal:request.controller.signal,isCurrent:()=>current(request)};
      try{
        for(const {owner} of request.owners){
          if(!current(request))return;
          if(!owner.isDirty())continue;
          const result=await owner[kind](context);
          if(!current(request)){if(active===request)finish(request,false);return;}
          if(kind==='preserve'&&result===false)throw Error('The draft was not kept.');
        }
        if(kind!=='preserve'&&request.owners.some(({owner})=>owner.isDirty()))throw Error('Draft edits remain.');
        finish(request,true);
      }catch{
        if(!current(request)){if(active===request)finish(request,false);return;}
        status.textContent=kind==='preserve'?'The draft could not be kept in this session. Your text remains; keep editing and try again.':kind==='save'?'The draft could not be saved. Your edits remain; review the form before trying again.':'The edits could not be discarded. Keep editing and review the form.';
      }finally{if(active===request)setPending(false);}
    };
    keep.addEventListener('click',()=>dismiss(request));
    preserve?.addEventListener('click',()=>void operation('preserve'));
    save?.addEventListener('click',()=>void operation('save'));
    discard.addEventListener('click',()=>void operation('discard'));
    dialog.addEventListener('cancel',event=>{event.preventDefault();dismiss(request);});
    dialog.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();dismiss(request);return;}
      if(event.key!=='Tab')return;
      const available=controls(),index=available.indexOf(doc.activeElement);
      if(index<0||event.shiftKey&&index===0||!event.shiftKey&&index===available.length-1){event.preventDefault();(event.shiftKey?available.at(-1):available[0]).focus();}
    });
    keep.focus();
  };

  return {
    register(owner){
      if(disposed)throw Error('Draft coordinator is disposed.');
      if(!owner||typeof owner.id!=='string'||!owner.id||typeof owner.destination!=='string'||!owner.destination||['scope','isDirty','discard','focus'].some(key=>typeof owner[key]!=='function')||['save','preserve'].some(key=>owner[key]!==undefined&&typeof owner[key]!=='function'))throw Error('Invalid settings draft owner.');
      if(owners.has(owner.id))throw Error('Settings draft owner is already registered.');
      owners.set(owner.id,owner);
      return ()=>{if(owners.get(owner.id)===owner){owners.delete(owner.id);updateScope();}};
    },
    async discardAndNavigate({from,proceed,cancel}={}){
      if(typeof proceed!=='function')throw Error('Navigation requires its owning proceed callback.');
      if(disposed||active?.pending){safeCancel({cancel});return false;}
      if(active)finish(active,false);
      const selected=[...owners.values()].filter(owner=>owner.destination===from&&owner.isDirty()).map(owner=>({owner,scope:scopeOf(owner)}));
      if(!selected.length){proceed();return true;}
      if(selected.some(({scope})=>scope===null)){safeCancel({cancel});return false;}
      return new Promise(resolve=>{
        const request={owners:selected,proceed,cancel,resolve,reject:()=>resolve(false),controller:new AbortController(),pending:true};active=request;
        void (async()=>{try{
          const context={signal:request.controller.signal,isCurrent:()=>current(request)};
          for(const {owner} of selected){
            if(!current(request))return finish(request,false);
            if(owner.isDirty()&&await owner.discard(context)===false)return finish(request,false);
            if(!current(request))return finish(request,false);
          }
          if(selected.some(({owner})=>owner.isDirty()))return finish(request,false);
          finish(request,true);
        }catch{finish(request,false);}})();
      });
    },
    requestNavigation({from,to,proceed,cancel}={}){
      if(typeof proceed!=='function')throw Error('Navigation requires its owning proceed callback.');
      if(disposed){safeCancel({cancel});return Promise.resolve(false);}
      if(active?.pending){safeCancel({cancel});return Promise.resolve(false);}
      if(active)finish(active,false);
      const selected=from===to?[]:[...owners.values()].filter(owner=>owner.destination===from&&owner.isDirty()).map(owner=>({owner,scope:scopeOf(owner)}));
      if(!selected.length){proceed();return Promise.resolve(true);}
      if(selected.some(({scope})=>scope===null)){safeCancel({cancel});return Promise.resolve(false);}
      return new Promise((resolve,reject)=>{
        const request={owners:selected,proceed,cancel,resolve,reject,opener:doc.activeElement,controller:new AbortController(),pending:false};
        active=request;
        try{prompt(request);}catch(error){finish(request,false);reject(error);}
      });
    },
    invalidate(){if(active)finish(active,false);},
    dispose(){if(disposed)return;disposed=true;if(active)finish(active,false);owners.clear();for(const name of events)win?.removeEventListener(name,updateScope);}
  };
}
