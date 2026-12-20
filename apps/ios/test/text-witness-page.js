// Evaluated only by the private simulator host inside the real Capacitor webview.
// Observe lifecycle and times. Never export DOM text, typed inputs, or identifiers.
if(!window.textWitness){
 const marks=[], seen=new Set();let since=performance.now(),submitted=false,firstSize=0,lastSize=0,after45=false;
 const rows=()=>[...document.querySelectorAll('#transcript li[data-role=assistant]')];
 const note=(name)=>{if(!seen.has(name)){seen.add(name);marks.push({phase:name,ms:Math.round(performance.now()-since)});}};
 function observe(){
  if(!submitted)return;
  for(const el of rows()){
   if(el.dataset.replyState==='streaming'&&el.querySelector('p')?.textContent.length){
    const size=el.querySelector('p').textContent.length;
    if(!firstSize)firstSize=size;
    if(size>lastSize&&lastSize>0&&performance.now()-since>45000)after45=true;
    lastSize=size;note('visiblePartial');
   }
   if(el.dataset.witnessOld!=='true' && el.dataset.replyState==='completed')note('visibleCompleted');
   if(el.dataset.witnessOld!=='true' && el.dataset.replyState==='interrupted')note('visibleInterrupted');
  }
 }
 new MutationObserver(observe).observe(document.documentElement,{subtree:true,childList:true,attributes:true,characterData:true});
 const plugin=window.Capacitor?.Plugins?.Assistant;
 const onNative=e=>{if(submitted&&e?.type==='textProgress')note('nativeProgress');};
 if(typeof plugin?.addListener==='function')plugin.addListener('event',onNative);
 else if(typeof window.Capacitor?.nativeCallback==='function')window.Capacitor.nativeCallback('Assistant','addListener',{eventName:'event'},onNative);
 window.textWitness=cmd=>{
  const input=document.querySelector('#text-input'),form=document.querySelector('#text-chat');
  if(cmd.action==='reset'){marks.length=0;seen.clear();submitted=false;firstSize=lastSize=0;after45=false;}
  if(cmd.action==='send' && !submitted && input && !input.disabled && form && typeof cmd.synthetic==='string'){
   for(const r of rows())r.dataset.witnessOld='true';
   submitted=true;since=performance.now();note('submit');input.value=cmd.synthetic;
   input.dispatchEvent(new Event('input',{bubbles:true}));form.requestSubmit();
  }
  if(cmd.action==='stop')document.querySelector('#stop')?.click();
  observe();
  const list=rows();
  const status=document.querySelector('#status')?.textContent??'';
  const reason=[['saved connection','restoring'],['private server and VPN','offline'],['Sign in once','signIn'],['Connect to your existing','emptyStore'],['could not be reached securely','network'],['Sign in again','signedOut'],['personal-phone session support','badAudience'],['could not confirm','unconfirmed'],['Only me is active','connected'],['unavailable','unavailable']].find(([literal])=>status.includes(literal))?.[1]??'other';
  return {after45,progressAdvanced:lastSize>firstSize,historyRecovered:status==='Reply recovered from saved history.',domState:document.readyState,elementCount:document.querySelectorAll('*').length,loadedURL:location.protocol==='capacitor:',hasBundledScript:!!document.querySelector('script[src]'),reason,hasInput:!!input,formReady:!!form,pluginPresent:!!plugin,ready:!!input&&!input.disabled&&!!document.querySelector('#assistant')?.value,
   sessionOpen:document.querySelector('#privacy')?.textContent?.startsWith('Personal session open')===true,
   statusConnected:document.querySelector('#connection-label')?.textContent==='Connected',
   selectedChat:!!document.querySelector('#history-list')?.value,
   retainedInterrupted:list.filter(x=>x.dataset.replyState==='interrupted'&&x.querySelector('p')?.textContent?.length).length,
   assistantRows:list.length,marks:[...marks]};
 };
}
