// Use the actual Control account, Skill and capability owners. The fragment
// supplies only their static controls. No extra document, auth or audio owner.
const uuid=id=>typeof id==='string'&&/^[0-9a-f-]{36}$/.test(id);
async function mountFragment(owner,name){
 const response=await fetch('/control/security.html',{credentials:'same-origin',signal:owner.signal,
   redirect:'error',cache:'no-store'});
 if(!response.ok||!response.headers.get('content-type')?.includes('text/html'))throw Error('Administration controls are unavailable.');
 const html=await response.text();
 if(html.length>262144||!owner.current())throw Error('Administration view changed.');
 const doc=new DOMParser().parseFromString(html,'text/html');
 const panel=doc.querySelector('[data-security-panel="'+name+'"]');
 if(!panel||panel.querySelector('script,style,iframe,link,object,embed,base,svg,video,audio,img')||
   [...panel.querySelectorAll('*')].some(node=>Array.from(node.attributes).some(a=>/^(on|src|action|formaction)/i.test(a.name))))
   throw Error('The administration template changed. Check the current application build.');
 panel.hidden=false;owner.root.append(document.adoptNode(panel));
 return panel;
}
async function proposals(o){
 const {root,element,button,api,current}=o;
 const rows=element('div'),review=element('div');
 let sequence=0;
 const clear=()=>{sequence++;review.replaceChildren();};
 const inspect=async id=>{
  clear();const ticket=sequence;
  const value=await api('/api/auth/v1/proposals/'+id);
  if(!current()||ticket!==sequence)return;
  if(!value.operation||!value.digest||typeof value.status!=='string')throw Error('The proposed change could not be verified.');
  const {operation,digest}=value;
  const title=element('h4','Exact change · '+value.status);
  const details=element('pre',JSON.stringify(operation,null,2));
  review.append(title,element('p','Expected revision · '+(operation.expectedRevision??'New record')),details);
  if(value.status==='proposed'){
   const label=element('label'),checkbox=element('input');checkbox.type='checkbox';
   label.append(checkbox,document.createTextNode('I reviewed the complete change above.'));
   const apply=button('Approve this version',async()=>{
    if(!checkbox.checked||ticket!==sequence||!current())return;
    clear();
    // The original digest is mandatory. A changed or consumed proposal
    // requires another review, even after a lost response.
    await api('/api/auth/v1/proposals/'+id+'/approve',{method:'POST',body:JSON.stringify({reviewedDigest:digest,humanConfirmed:true})});
    o.done('The reviewed version was accepted. Check its owner for the effective result.');await load();
   });
   apply.disabled=true;checkbox.onchange=()=>{apply.disabled=!checkbox.checked;};
   review.append(label,apply);
  }
  title.tabIndex=-1;title.focus();
 };
 const load=async()=>{
  clear();const data=await api('/api/auth/v1/proposals');
  if(!current())return;
  if(data?.schemaVersion!=='1.0.0'||!Array.isArray(data.proposals)||data.proposals.length>100)throw Error('Could not verify proposal history.');
  rows.replaceChildren();
  for(const proposal of data.proposals){
   if(!uuid(proposal.proposalId))throw Error('Proposal identity changed.');
   const item=element('article');
   item.append(element('h4',proposal.resource||'Configuration'),
    element('p',[proposal.method,proposal.status,new Date(proposal.createdAt).toLocaleString()].join(' · ')),
    button('Review exact change',()=>inspect(proposal.proposalId)));
   rows.append(item);
  }
  if(!data.proposals.length)rows.append(element('p','No current proposals for this sign-in.'));
  if(o.requestId&&data.proposals.some(p=>p.proposalId===o.requestId))await inspect(o.requestId);
 };
 const refresh=button('Refresh proposals',load);
 root.append(element('p','Only proposals from this sign-in and current context are available.'),refresh,rows,review);
 await load();return refresh;
}
export async function mountAdministration(o){
 const name=o.route.name;
 if(name==='proposals')return proposals(o);
 const controls=await import('/control/security.js');
 const panel=await mountFragment(o,name);
 const $=id=>panel.querySelector('#'+id);
 const {el,fields,table}=controls.securityElements();
 const request=(path,body)=>o.api(path,body===undefined?{}:{method:'POST',body:JSON.stringify(body)});
 const assistant=()=>{
  if(!o.current()||!o.scope.assistantId)throw Error('Select an Assistant before reviewing access.');
  return o.scope.assistantId;
 };
 const base=()=>'/api/authority/v1/assistants/'+encodeURIComponent(assistant());
 if(name==='people'){
  const users=controls.installUserDirectory({$,auth:window.lifestreamAuth,request,el,visible:o.current});
  o.onDispose(users.clear);await users.refresh();
  if(o.current())await o.actions.roles?.(o);
  return $('security-username');
 }
 if(name==='skills'){
  const skills=controls.installSkillDirectory({$,base,request,el,fields,status:o.show,run:o.run,
   button(parent,label,action){const control=o.button(label,action);parent.append(control);return control;}});
  o.onDispose(skills.clear);await skills.refresh();return $('security-refresh-skills');
 }
 if(name!=='capabilities')throw Error('Unknown administration destination.');
 const [{installPwceActions},{installCapabilityPermissions}]=await Promise.all([
   import('/control/pwce-actions.js'),import('/control/capability-permissions.js')]);
 if(!o.current())return;
 const s={el,fields,table,assistant,request,base,epoch:()=>o.current()?1:2};
 const identity=o.scope.userContext.context;
 const bindings={surface:panel,get:$,listen:o.listen,scopeKey:()=>'.'+identity.effectiveUserId+'.'+identity.generation};
 const pwce=installPwceActions(s,bindings),cap=installCapabilityPermissions(s,pwce,bindings);
 o.onDispose(()=>{cap.clear();pwce.clear();});
 $('cap-disclosure').onclick=()=>o.actions.open('session');
 cap.show('prepare');
 if(o.requestId&&uuid(o.requestId))await cap.selectRequest(o.requestId);
 return $('cap-refresh');
}
