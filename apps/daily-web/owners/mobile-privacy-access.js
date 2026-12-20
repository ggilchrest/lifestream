// Discovery only: the existing audience owner retains every privacy action and
// its trusted-click check. Opening these controls never declares a session private.
export function installMobilePrivacyAccess({document:doc,window:win,loadDraftCoordinator=()=>import('./settings-draft.js').then(m=>m.getSettingsDraftCoordinator())}) {
 const room=doc.getElementById('native-daily-room');
 if(!room||!doc.body.hasAttribute('data-native-daily-product'))return null;
 const panel=doc.createElement('section'),message=doc.createElement('p'),action=doc.createElement('button');
 panel.id='mobile-privacy-access';panel.className='context-notice';panel.setAttribute('aria-label','Session privacy');panel.hidden=true;
 message.setAttribute('role','status');action.type='button';action.textContent='Open Unlock controls';
 panel.append(message,action);room.before(panel);
 const headerEntry=doc.getElementById('open-session-privacy'),settingsEntry=doc.getElementById('settings-session-privacy');
 const width=win.matchMedia('(max-width: 1023px)');let closed=false,failed=false,navigation=0,borrowed=null,opener=null;
 const refresh=()=>{
  if(closed)return;
  panel.hidden=!width.matches||!win.lifestreamAuth?.session||doc.documentElement.dataset.audienceProtected!=='true';
  if(panel.hidden)return;
  const unlock=doc.querySelector('[data-audience-unlock]'),status=doc.querySelector('[data-audience-status]');
  message.textContent=failed?'Privacy controls could not be opened. Reload this page to check again.':unlock?.disabled?'Private content remains protected. Unlock is currently unavailable. '+(status?.textContent||'Open the controls to check the current session.'):'Private content remains protected. Open the controls and choose Unlock personal session only when this device is private.';
 };
 // Borrow the original public control host. Keep its controller, listeners,
 // trusted-click checks and current authenticated binding; never duplicate it.
 const surface=doc.createElement('section'),heading=doc.createElement('h2'),dismiss=doc.createElement('button'),content=doc.createElement('div');
 surface.id='session-privacy-surface';surface.className='session-privacy-surface';surface.hidden=true;surface.setAttribute('role','region');surface.setAttribute('aria-labelledby','session-privacy-surface-title');
 heading.id='session-privacy-surface-title';heading.textContent='Session privacy';dismiss.type='button';dismiss.textContent='Close privacy controls';dismiss.setAttribute('aria-label','Close privacy controls');
 surface.append(heading,dismiss,content);doc.body.append(surface);
 const closeControls=(restoreFocus=true)=>{
  surface.hidden=true;
  if(borrowed){const {host,marker}=borrowed;borrowed=null;if(marker.parentNode)marker.parentNode.insertBefore(host,marker);marker.remove();}
  if(restoreFocus){const target=opener?.isConnected!==false&&opener?.getClientRects?.().length?opener:headerEntry;target?.focus();}opener=null;
 };
 dismiss.onclick=()=>closeControls();
 const escape=event=>{if(event.key==='Escape'&&!surface.hidden&&!doc.querySelector('dialog[open]')){event.preventDefault();closeControls();}};
 doc.addEventListener('keydown',escape);
 const openControls=()=>{
  if(closed)return false;
  const host=doc.querySelector('[data-daily-privacy-host]'),unlock=host?.querySelector('[data-audience-unlock]');
  if(!host||!unlock||!host.parentNode){failed=true;refresh();return false;}
  try {
   if(!borrowed){const marker=doc.createElement('span');marker.hidden=true;host.parentNode.insertBefore(marker,host);opener=doc.activeElement;borrowed={host,marker};content.append(host);}
   surface.hidden=false;failed=false;
   (unlock.disabled?host.querySelector('[data-audience-refresh]'):unlock)?.focus();
  } catch {failed=true;closeControls(false);}
  refresh();return !failed;
 };
 // Static HTML entry points are public navigation. They never depend on the
 // private display verdict, screen width, or completion of session bootstrap.
 action.onclick=openControls;if(headerEntry)headerEntry.onclick=openControls;
 if(settingsEntry)settingsEntry.onclick=async()=>{
  const dialog=doc.getElementById('native-settings-dialog'),session=win.lifestreamAuth?.session,ticket=++navigation;
  try {
   const coordinator=await loadDraftCoordinator();
   if(closed||ticket!==navigation||session!==win.lifestreamAuth?.session)return false;
   return await coordinator.requestNavigation({from:'settings',to:'session-privacy',proceed:()=>{
    if(closed||ticket!==navigation||session!==win.lifestreamAuth?.session)return;
    dialog?.close();openControls();
   }});
  }catch{failed=true;refresh();return false;}
 };
 const observer=new win.MutationObserver(refresh);
 observer.observe(doc.documentElement,{attributes:true,attributeFilter:['data-audience-protected']});
 const privacy=doc.querySelector('[aria-label="Audience privacy"]');
 if(privacy)observer.observe(privacy,{attributes:true,attributeFilter:['disabled'],childList:true,characterData:true,subtree:true});
 const events=['lifestream-auth','lifestream-audience','lifestream-user-context','lifestream-session-context'];
 for(const event of events)win.addEventListener(event,refresh);
 width.addEventListener('change',refresh);
 const dispose=()=>{closeControls(false);surface.remove();doc.removeEventListener('keydown',escape);closed=true;navigation++;if(headerEntry)headerEntry.onclick=null;if(settingsEntry)settingsEntry.onclick=null;observer.disconnect();width.removeEventListener('change',refresh);for(const event of events)win.removeEventListener(event,refresh);panel.remove();};
 win.addEventListener('pagehide',dispose,{once:true});
 void win.lifestreamAuth?.ready?.then(refresh).catch(()=>{});refresh();
 return {refresh,dispose,closeControls};
}
if(typeof document!=='undefined'&&typeof window!=='undefined')installMobilePrivacyAccess({document,window});
