// A structured projection of the existing session operation; never imported authority.
export function installSessionDefinition({listen=(node,...args)=>node.addEventListener(...args),embedded=false,anchor,api}) {
 anchor.id='session-definition-panel';anchor.className='card';
 anchor.innerHTML=`<details>
   <summary>Advanced session settings</summary>
   <p>Edit the settings file for this sign-in. Review changes before applying them.</p>
   <label for="session-definition-json">Settings (JSON)</label>
   <textarea id="session-definition-json" rows="7" spellcheck="false" disabled></textarea>
   <div class="actions">
    <button type="button" data-definition-preview disabled>Preview changes</button>
    <button type="button" data-definition-apply disabled hidden>Apply changes</button>
    <button type="button" class="secondary" data-definition-download disabled>Download</button>
    <button type="button" class="secondary" data-definition-load hidden>Discard edits</button>
   </div>
   <p role="status" data-definition-status></p><pre class="context-inspector" data-definition-review></pre>
  </details>`;
 const $=s=>anchor.querySelector(s),editor=$('#session-definition-json'),post=body=>api('/api/runtime/v1/session-definition',{method:'POST',body:JSON.stringify(body)});let epoch=0,snapshot=null,review=null,lastApplied=null;
 const details=$('details'),reload=$('[data-definition-load]');
 const permitted=()=>window.lifestreamAuth?.mode==='local-password'&&!!window.lifestreamAuth.session&&document.documentElement.dataset.audienceProtected!=='true'&&!document.hidden;
 const invalidate=()=>{review=null;$('[data-definition-apply]').disabled=true;$('[data-definition-apply]').hidden=true;$('[data-definition-review]').textContent='';};
 const clear=()=>{snapshot=null;invalidate();editor.disabled=true;editor.value='';reload.hidden=true;$('[data-definition-download]').disabled=true;$('[data-definition-preview]').disabled=true;$('[data-definition-status]').textContent='';};
 const load=async()=>{const ticket=++epoch;clear();anchor.hidden=!permitted();if(anchor.hidden||!details.open)return;$('[data-definition-status]').textContent='Loading current settings…';try{const value=await api('/api/runtime/v1/session-definition');if(ticket!==epoch||!permitted())return;snapshot=value;editor.disabled=!value.endpointId;editor.value=JSON.stringify(value.definition,null,2);$('[data-definition-download]').disabled=false;$('[data-definition-preview]').disabled=!value.endpointId;$('[data-definition-status]').textContent=lastApplied?.sessionId===window.lifestreamAuth.session?.sessionId&&lastApplied.revision===value.sessionRevision?`Applied to this sign-in at session revision ${value.sessionRevision}. Capture and playback were not started.`:value.endpointId?`Session revision ${value.sessionRevision}. Edit the JSON, then preview changes.`:'Save your choice under Conversation privacy first.';}catch(error){if(ticket!==epoch||!permitted())return;reload.hidden=false;reload.textContent='Try again';$('[data-definition-status]').textContent=error.status===403?'Private session settings are unavailable for this sign-in.':error.message;}};
 editor.addEventListener('input',()=>{epoch++;lastApplied=null;reload.hidden=false;reload.textContent='Discard edits';invalidate();$('[data-definition-status]').textContent='Definition changed. Preview again before applying.';});
 $('[data-definition-load]').onclick=()=>{lastApplied=null;void load();};
 $('[data-definition-preview]').onclick=async()=>{const ticket=++epoch;invalidate();if(!permitted()||!snapshot?.endpointId)return;try{const definition=JSON.parse(editor.value),value=await post({operation:'preview',definition,expectedRevision:snapshot.sessionRevision});if(ticket!==epoch||!permitted())return;review=value;$('[data-definition-review]').textContent=value.changes.length?value.changes.map(change=>`${change.field}: ${change.before} → ${change.after}`).join('\n'):'No setting values change.';$('[data-definition-status]').textContent='Preview only. '+value.applyBehavior;$('[data-definition-apply]').hidden=false;$('[data-definition-apply]').disabled=false;}catch(error){if(ticket===epoch)$('[data-definition-status]').textContent='Preview unavailable. '+error.message;}};
 $('[data-definition-apply]').onclick=async()=>{if(!permitted()||!review)return;const ticket=++epoch,value=review;invalidate();try{const applied=await post({operation:'apply',definition:value.definition,expectedRevision:value.sessionRevision,reviewDigest:value.reviewDigest});if(ticket!==epoch||!permitted())return;lastApplied={sessionId:window.lifestreamAuth.session.sessionId,revision:applied.sessionRevision};window.dispatchEvent(new CustomEvent('lifestream-session-context'));await load();if(!permitted()||snapshot?.sessionRevision!==applied.sessionRevision)return;$('[data-definition-status]').textContent=`Applied to this sign-in at session revision ${applied.sessionRevision}. Capture and playback were not started.`;}catch(error){if(ticket===epoch)$('[data-definition-status]').textContent='Apply could not be confirmed. Load current settings before retrying. '+error.message;}};
 $('[data-definition-download]').onclick=()=>{if(!permitted()||!snapshot)return;const url=URL.createObjectURL(new Blob([JSON.stringify(snapshot.definition,null,2)+'\n'],{type:'application/json'})),link=document.createElement('a');link.href=url;link.download='lifestream-session-settings.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),3000);};
 const changed=()=>{epoch++;clear();anchor.hidden=!permitted();if(!anchor.hidden&&details.open&&(embedded?embedded.current():location.hash==='#session'))void load();};
 details.addEventListener('toggle',()=>{if(details.open&&!snapshot)void load();});
 // An unconfigured desktop can show the admin page before the runtime
 // permits the file read. Retry only the missing snapshot when it becomes available.
 listen(window,'lifestream-session-file-ready',()=>{if(details.open&&!snapshot&&permitted()&&(embedded?embedded.current():location.hash==='#session'))void load();});
 for(const name of ['lifestream-auth','lifestream-assistant','lifestream-audience','hashchange'])listen(window,name,changed);
 // Withdraw a pending review and load the current settings when permitted.
 listen(window,'lifestream-session-context',changed);
 listen(document,'visibilitychange',changed);listen(window,'pagehide',()=>{epoch++;clear();anchor.hidden=true;});if(!embedded)void window.lifestreamAuth.ready.then(changed);
 return {clear,refresh:()=>{details.open=true;}};
}
