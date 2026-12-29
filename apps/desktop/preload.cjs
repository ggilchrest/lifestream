const {contextBridge,ipcRenderer}=require('electron');

// A change delivered during the initial read takes priority over that reply.
contextBridge.exposeInMainWorld('lifestreamDesktop',Object.freeze({
 onPrivacyLock(callback){
  if(typeof callback!=='function')return;
  let current=true,seen=false;
  const listener=(_event,locked)=>{
   if(!current)return;
   seen=true;
   callback(locked!==false);
  };
  ipcRenderer.on('privacy-lock',listener);
  const initial=value=>{if(current&&!seen)listener(null,value);};
  ipcRenderer.invoke('privacy-lock-state').then(initial,()=>initial(true));
  return ()=>{current=false;ipcRenderer.removeListener('privacy-lock',listener);};
 }
}));
