// Explicit owner review only. The server remains the sole source of current
// metadata, correction eligibility and revision-bound control authority.
const ref=value=>typeof value==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/u.test(value);
const instant=value=>Number.isSafeInteger(value)&&Math.abs(value)<=8640000000000000;
const date=value=>instant(value)?new Date(value).toISOString():'Not specified';
const revision=value=>Number.isSafeInteger(value)&&value>=1;
const refs=value=>Array.isArray(value)&&value.length<=128&&value.every(ref);
const nullableRef=value=>value===null||ref(value);
const nullableDate=value=>value===null||instant(value);
const controlValid=value=>value&&typeof value.handled==='boolean'&&typeof value.muted==='boolean'&&nullableDate(value.snoozedUntil)&&nullableRef(value.correctionRef);
const findingValid=f=>f&&ref(f.canonicalRef)&&ref(f.materialRevision)&&ref(f.purposeRef)&&revision(f.revision)&&
 controlValid(f.control)&&['qualified','tentative','conflicting'].includes(f.uncertainty)&&
 ['pending','deferred','verify','dismissed'].includes(f.disposition)&&['sourceBacked','waitingWindow','uncertain','scopeCorrection','noUsefulOpportunity'].includes(f.reason)&&
 nullableDate(f.eventAt)&&nullableDate(f.actionAt)&&nullableRef(f.areaRef)&&[f.actionDeadline,f.earliestUsefulAt,f.lastUsefulAt,f.expiresAt,f.nextEvaluationAt].every(instant)&&
 refs(f.factRefs)&&refs(f.interestRefs)&&refs(f.obligationRefs)&&Array.isArray(f.sources)&&f.sources.length<=8&&
 f.sources.every(s=>s&&[s.sourceRef,s.revisionRef,s.policyRef,s.rightsRef].every(ref)&&instant(s.validUntil));
const feedbackValid=f=>f&&ref(f.entryId)&&revision(f.revision)&&revision(f.entryRevision)&&f.tentative===true&&
 (f.emoji===null||typeof f.emoji==='string'&&f.emoji.length<=128)&&(f.correction===null||typeof f.correction==='string'&&f.correction.length<=1000)&&nullableRef(f.emojiRef)&&nullableRef(f.correctionRef);
function checked(value){
 if(!value||value.execution!=='disabled'||value.authority!==false||typeof value.erasureAvailable!=='boolean'||!ref(value.policyRevision)||
 !Array.isArray(value.feedback)||value.feedback.length>20||!value.feedback.every(feedbackValid)||
 !Array.isArray(value.findings)||value.findings.length>128||!value.findings.every(r=>r&&['public','private'].includes(r.lane)&&findingValid(r.finding)))throw Error('Unavailable review');
 if(new Set(value.findings.map(r=>r.finding.canonicalRef)).size!==value.findings.length)throw Error('Ambiguous review');
 return value;
}
const reasons={sourceBacked:'Source-backed',waitingWindow:'Waiting for a useful window',uncertain:'Uncertain evidence',scopeCorrection:'Scope correction',noUsefulOpportunity:'No useful opportunity'};

export function mountDiscoveryReview({panel,api,owner,isCurrent,now=Date.now}){
 const doc=panel.ownerDocument;
 const add=(parent,tag,text)=>{const node=doc.createElement(tag);node.textContent=text;parent.append(node);return node;};
 const path='/api/admin/v1/assistants/'+encodeURIComponent(owner.assistantId)+'/relationships/'+encodeURIComponent(owner.relationship.id)+'/discovery-review/v1';
 add(panel,'p','Discovery execution is disabled. This is a private review of saved metadata and tentative owner feedback, not new research or verified facts.');
 add(panel,'p','Erasure is unavailable here.');
 const refresh=add(panel,'button','Inspect current discovery review');refresh.type='button';
 const status=add(panel,'p','Inspect to view currently permitted saved findings and feedback.');status.setAttribute('role','status');
 const results=add(panel,'section','');results.setAttribute('aria-label','Current discovery review');
 let request=null,disposed=false,expiry=null;
 const current=()=>!disposed&&isCurrent();
 function clear(){clearTimeout(expiry);expiry=null;results.replaceChildren();}
 function retire(){disposed=true;request?.abort();request=null;clear();panel.replaceChildren();}
 function field(parent,label,type,value){
  const wrapper=add(parent,'label',label+' '),input=doc.createElement('input');input.type=type;
  input.setAttribute('aria-label',label);
  if(type==='checkbox')input.checked=value;else input.value=value;
  wrapper.append(input);return input;
 }
 function render(value){
  clear();
  const feedback=add(results,'section','');add(feedback,'h3','Current feedback (tentative)');
  if(!value.feedback.length)add(feedback,'p','No current feedback available.');
  for(const item of value.feedback){
   const row=add(feedback,'div','');add(row,'p',`Message reference: ${item.entryId} — feedback revision ${item.revision}`);
   if(item.emoji!==null)add(row,'p',`Reaction: ${item.emoji}`);
   if(item.correction!==null)add(row,'p',`Owner correction: ${item.correction}`);
   if(item.correctionRef!==null)add(row,'p',`Correction reference: ${item.correctionRef}`);
  }
  const findings=add(results,'section','');add(findings,'h3','Saved findings');
  if(!value.findings.length)add(findings,'p','No current saved findings available.');
  let earliest=Infinity;
  for(const row of value.findings){
   const f=row.finding,limit=Math.min(f.expiresAt,...f.sources.map(s=>s.validUntil));
   if(limit<=now())continue;
   earliest=Math.min(earliest,limit);
   const item=add(findings,'article','');add(item,'h4',f.canonicalRef);
   add(item,'p',`${row.lane==='public'?'Public':'Private'} saved metadata — ${f.disposition} — ${reasons[f.reason]} — ${f.uncertainty} evidence`);
   for(const [label,data] of [['Material revision',f.materialRevision],['Purpose reference',f.purposeRef],['Area reference',f.areaRef??'Not specified'],['Event date',date(f.eventAt)],['Action date',date(f.actionAt)],['Action deadline',date(f.actionDeadline)],['Earliest useful',date(f.earliestUsefulAt)],['Last useful',date(f.lastUsefulAt)],['Next review',date(f.nextEvaluationAt)],['Expires',date(f.expiresAt)]])add(item,'p',label+': '+data);
   for(const s of f.sources)add(item,'p',`Source reference: ${s.sourceRef} / ${s.revisionRef} — valid until ${date(s.validUntil)}`);
   for(const [label,list] of [['Fact references',f.factRefs],['Interest references',f.interestRefs],['Obligation references',f.obligationRefs]])if(list.length)add(item,'p',label+': '+list.join(', '));
   const form=add(item,'form','');form.setAttribute('aria-label','Owner controls for '+f.canonicalRef);
   const handled=field(form,'Handled','checkbox',f.control.handled),muted=field(form,'Muted','checkbox',f.control.muted);
   const snooze=field(form,'Snoozed until (UTC, blank clears)','datetime-local',f.control.snoozedUntil===null?'':date(f.control.snoozedUntil).slice(0,-1));
   snooze.step='0.001';snooze.max=date(f.expiresAt).slice(0,-1);
   add(form,'p','Current correction: '+(f.control.correctionRef??'None'));
   let select=null;
   if(refs(row.allowedCorrectionRefs)&&new Set(row.allowedCorrectionRefs).size===row.allowedCorrectionRefs.length){
    const label=add(form,'label','Correction reference ');select=doc.createElement('select');select.setAttribute('aria-label','Correction reference');label.append(select);
    const option=(value,text)=>{const el=add(select,'option',text);el.value=value;};
    option('','None');
    for(const id of row.allowedCorrectionRefs)option(id,id);
    if(f.control.correctionRef&&!row.allowedCorrectionRefs.includes(f.control.correctionRef)){option(f.control.correctionRef,'Current correction (not selectable)');select.lastElementChild.disabled=true;}
    select.value=f.control.correctionRef??'';
   }else add(form,'p','Correction selection is unavailable in this review.');
   const save=add(form,'button','Save owner controls');save.type='submit';
   form.onsubmit=event=>{
    event.preventDefault();if(!event.isTrusted||!current()||request||now()>=limit)return;
    const snoozedUntil=snooze.value?Date.parse(snooze.value+'Z'):null;
    if(snoozedUntil!==null&&(!instant(snoozedUntil)||snoozedUntil>f.expiresAt)){status.textContent='Choose a valid UTC snooze time before expiry.';return;}
    const correctionRef=select?(select.value||null):f.control.correctionRef;
    if(correctionRef!==f.control.correctionRef&&correctionRef!==null&&!row.allowedCorrectionRefs.includes(correctionRef))return;
    void perform({operation:'control',policyRevision:value.policyRevision,canonicalRef:f.canonicalRef,expectedRevision:f.revision,control:{handled:handled.checked,muted:muted.checked,snoozedUntil,correctionRef}});
   };
  }
  if(value.findings.length&&!findings.querySelector('article'))add(findings,'p','No unexpired saved findings available.');
  if(Number.isFinite(earliest))expiry=setTimeout(()=>{if(current()){clear();status.textContent='Saved review expired. Inspect again to check current metadata.';}},Math.min(2147483647,Math.max(0,earliest-now())));
 }
 async function perform(body){
  if(!current()||request)return;
  clear();refresh.disabled=true;status.textContent=body.operation==='inspect'?'Checking current saved review…':'Saving owner controls…';
  const token=new AbortController();request=token;
  try{
   const value=await api(path,{method:'POST',body:JSON.stringify(body),signal:token.signal});
   if(!current()||request!==token)return;
   if(body.operation==='inspect'){render(checked(value));status.textContent='Current saved review. No discovery work was started.';}
   else{
    if(value?.execution!=='disabled'||value.authority!==false||!findingValid(value.finding)||value.finding.canonicalRef!==body.canonicalRef||value.finding.revision!==body.expectedRevision+1||
     !Object.keys(body.control).every(key=>value.finding.control[key]===body.control[key]))throw Error('Unconfirmed control');
    status.textContent='Owner controls saved. Inspect again to view current metadata.';
   }
  }catch{
   if(current()&&request===token){clear();status.textContent=body.operation==='inspect'?'Current discovery review unavailable.':'Change unavailable or no longer current. Inspect again before another change.';}
  }finally{if(request===token){request=null;if(current())refresh.disabled=false;else retire();}}
 }
 refresh.onclick=event=>{if(event.isTrusted)void perform({operation:'inspect'});};
 return {retire};
}
