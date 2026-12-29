// Review text is derived only from exact server-returned parameters.
export const title={
 'camera.captureFrame':['Capture one frame','Approve one frame'],
 'vision.identifySubject':['Check a possible match','Approve identification'],
 'world.enrollItem':['Remember a physical item','Approve enrollment'],
 'world.searchForObject':['Search selected places','Approve search']
};
export function node(name,value,className){
 const element=document.createElement(name);
 if(value!==undefined)element.textContent=value;
 if(className)element.className=className;
 return element;
}
export function field(text,control){
 const label=node('label');
 label.append(node('span',text),control);
 return label;
}
export function button(label,click,style='secondary'){
 const control=node('button',label,style);
 control.type='button';
 control.onclick=event=>{if(event.isTrusted&&!control.disabled)click();};
 return control;
}
export const stack=(...children)=>{
 const row=node('div',undefined,'item-stack');
 row.append(...children);return row;
};
export const actions=(...children)=>{
 const row=node('div',undefined,'item-actions');
 row.append(...children);return row;
};
export function smallInput(size,value=''){
 const input=node('input');
 input.maxLength=size;input.type='text';input.value=value;input.autocomplete='off';
 return input;
}
export const time=stamp=>new Date(stamp).toLocaleString();
export function numeric(min,max,value){
 const input=node('input');
 Object.assign(input,{type:'number',min,max,value,step:1});
 return input;
}
export function reviewPanel({siteRef,account,review,approve,decline,meaning}){
 const {capability,parameters}=review.effect;
 const [name,confirm]=title[capability];
 const panel=node('section',undefined,'item-review');
 panel.dataset.objectReview='';panel.tabIndex=-1;
 panel.setAttribute('aria-label',name);
 panel.append(node('strong','Approval required','item-alert'),node('h4',name));
 const facts=node('dl');
 const detail=(label,value)=>{const row=node('div');row.append(node('dt',label),node('dd',value));facts.append(row);};
 detail('Account',account);detail('Site',siteRef);
 if(capability==='world.enrollItem'){
  detail('Item',parameters.label);
  detail('Identity',parameters.itemRef?'Update selected item at revision '+parameters.expectedRevision:
    parameters.createDistinct?'Create a separate item':'Create an item');
  detail('Evidence',parameters.basis.mediaRef?'Use the approved temporary frame.':'Use sighting '+parameters.basis.evidenceRef);
  detail('Personal memory',meaning||'No personal description will be saved.');
 }
 if(capability==='camera.captureFrame'||capability==='world.searchForObject'){
  detail('Sources',review.targets.map(source=>source.siteRef+' · '+source.spaceRef+' · '+source.sourceRef+' ('+source.status+')').join('\n'));
  detail('Limit',parameters.frameBudget+(parameters.frameBudget===1?' frame':' frames')+' over at most '+parameters.durationMs/1000+' seconds');
  if(capability==='world.searchForObject'){
   detail('Item',review.candidates?.[0]?.label??parameters.itemRef);
   detail('Coverage',parameters.sourceBudget+(parameters.sourceBudget===1?' source':' sources')+' at most. Frames must be at most '+parameters.maxAgeMs/1000+' seconds old.');
  }
 }
 if(capability==='vision.identifySubject')detail('Input','Use the approved frame once to rank possible items.');
 if(parameters.use||parameters.basis?.use){
  const use=parameters.use??parameters.basis.use;
  detail('Recipient',use.recipientRef+' · local only');
  detail('Handling','Private, temporary frame. No microphone or video recording.');
 }
 detail('Review expires',time(review.expiresAt));
 panel.append(facts,actions(button('Decline',decline),button(confirm,approve,'item-primary')));
 return panel;
}

export function searchResult(card,result){
 const descriptions={found:'Possible match found',ambiguous:'More than one possible match',
  notDetected:'No match in the checked frames',unavailable:'No usable sources',timedOut:'Search timed out',outcomeUnknown:'Search incomplete'};
 if(result.outcome)card.append(node('h4',descriptions[result.outcome]));
 if(result.uncertainty)card.append(node('h4',result.candidates.length?'Possible matches':'No matching item detected'));
 if(result.candidates?.length){
  const list=node('ol');
  for(const item of result.candidates)list.append(node('li',item.label+' · score '+item.score.toFixed(2)));
  card.append(list,node('p',result.scoreMeaning,'item-subtle'));
 }
 if(result.providerRef)card.append(node('p','Checked locally by '+result.providerRef));
 if(result.coverage?.length){
  const labels={measured:'checked',offline:'offline',budget:'outside the limit',denied:'permission withheld',
   busy:'in use',expired:'expired',stale:'too old',provider:'provider unavailable',scope:'outside scope',
   cancelled:'stopped',completed:'search already complete'};
  const list=node('ul');
  for(const row of result.coverage)list.append(node('li',typeof row==='string'?row:
   row.siteRef+' · '+row.spaceRef+' · '+row.sourceRef+' — '+labels[row.reason]+' ('+row.frames+(row.frames===1?' frame)':' frames)')));
  card.append(list);
 }
 for(const note of result.limitations??[])card.append(node('p',note,'item-subtle'));
}
