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
 const width=win.matchMedia('(max-width: 1023px)');let closed=false,failed=false,navigation=0;
 const refresh=()=>{
  if(closed)return;
  panel.hidden=!width.matches||!win.lifestreamAuth?.session||doc.documentElement.dataset.audienceProtected!=='true';
  if(panel.hidden)return;
  const unlock=doc.querySelector('[data-audience-unlock]'),status=doc.querySelector('[data-audience-status]');
  message.textContent=failed?'Privacy controls could not be opened. Reload this page to check again.':unlock?.disabled?'Private content remains protected. Unlock is currently unavailable. '+(status?.textContent||'Open the controls to check the current session.'):'Private content remains protected. Open the controls and choose Unlock personal session only when this device is private.';
 };
 const openControls=()=>{
  if(closed)return false;
  const show=doc.getElementById('show-activity'),tab=doc.getElementById('tab-assistant'),menu=doc.getElementById('session-menu'),unlock=doc.querySelector('[data-audience-unlock]');
  if(!show||!tab||!menu||!unlock){failed=true;refresh();return;}
  try {
   // Navigation clicks only. In particular, never .click() the Unlock button:
   // its real, trusted Human click remains owned by audience.js.
   show.click();tab.click();menu.open=true;failed=false;
   const focus=unlock.disabled?doc.querySelector('[data-audience-refresh]'):unlock;
   (focus??menu.querySelector('summary'))?.focus();menu.scrollIntoView({block:'nearest'});
  } catch {failed=true;}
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
 const dispose=()=>{closed=true;navigation++;if(headerEntry)headerEntry.onclick=null;if(settingsEntry)settingsEntry.onclick=null;observer.disconnect();width.removeEventListener('change',refresh);for(const event of events)win.removeEventListener(event,refresh);panel.remove();};
 win.addEventListener('pagehide',dispose,{once:true});
 void win.lifestreamAuth?.ready?.then(refresh).catch(()=>{});refresh();
 return {refresh,dispose};
}
if(typeof document!=='undefined'&&typeof window!=='undefined')installMobilePrivacyAccess({document,window});
