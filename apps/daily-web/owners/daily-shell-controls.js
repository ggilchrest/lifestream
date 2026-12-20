// UI adapters delegate to the original privacy/session owners; they create no authority.
export function installDailySessionQuickSelect({menu,select,apply,status,document:doc=globalThis.document,requestNavigation=async request=>{request.proceed();return true;}}){
 let disposed=false,busy=false;
 const source=()=>({panel:doc.getElementById('session-context-panel'),select:doc.getElementById('session-audience'),apply:doc.getElementById('session-context-apply'),status:doc.getElementById('session-context-status')});
 const refresh=()=>{const current=source(),ready=!!current.select&&!!current.apply&&!current.panel?.hidden&&!current.select.disabled&&!current.apply.disabled;select.disabled=apply.disabled=disposed||busy||!ready;if(!busy&&current.select)select.value=current.select.value;status.textContent=current.status?.textContent||(!ready?'Session choices are unavailable until the current account is ready.':'Changes use the existing session privacy checks.');};
 const toggle=()=>{if(menu.open)refresh();};
 const save=async()=>{
  if(disposed||busy||apply.disabled)return;
  const desired=select.value;if(!['unknown','authenticatedSession'].includes(desired))return;
  busy=true;apply.disabled=true;select.disabled=true;
  try{await requestNavigation({from:'settings',to:'session-quick-choice',proceed:()=>{const current=source();if(disposed||current.panel?.hidden||!current.select||current.select.disabled||!current.apply||current.apply.disabled)return;current.select.value=desired;current.select.dispatchEvent(new Event('change',{bubbles:true}));if(!current.apply.disabled)current.apply.click();}});}finally{busy=false;refresh();}
 };
 const outside=event=>{if(!disposed&&menu.open&&!menu.contains?.(event.target))menu.open=false;};
 const key=event=>{if(event.key==='Escape'&&menu.open){event.preventDefault();menu.open=false;menu.querySelector('summary')?.focus();}};
 const originalPanel=source().panel,Observer=doc.defaultView?.MutationObserver??globalThis.MutationObserver,observer=originalPanel&&Observer?new Observer(refresh):null;
 observer?.observe(originalPanel,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['disabled','hidden']});
 doc.addEventListener?.('pointerdown',outside);doc.addEventListener?.('click',outside);
 menu.addEventListener('toggle',toggle);menu.addEventListener('keydown',key);apply.addEventListener('click',save);refresh();
 return {refresh,dispose(){disposed=true;observer?.disconnect();doc.removeEventListener?.('pointerdown',outside);doc.removeEventListener?.('click',outside);menu.removeEventListener('toggle',toggle);menu.removeEventListener('keydown',key);apply.removeEventListener('click',save);}};
}

export function installDialogBackdropDismiss(dialog,dismiss){
 // Backdrop events are retargeted to the dialog. An empty area INSIDE its box is not a backdrop.
 const outside=event=>{const r=dialog.getBoundingClientRect();return event.target===dialog&&(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom);};
 let beganOutside=false;
 const down=event=>{beganOutside=outside(event);};
 const click=event=>{const dismissible=beganOutside&&outside(event);beganOutside=false;if(dialog.open&&dismissible)void dismiss();};
 dialog.addEventListener('pointerdown',down);dialog.addEventListener('click',click);
 return ()=>{dialog.removeEventListener('pointerdown',down);dialog.removeEventListener('click',click);};
}
