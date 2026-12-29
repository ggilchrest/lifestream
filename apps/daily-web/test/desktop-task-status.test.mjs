import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {randomUUID as id} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {unifiedDesktopConsumerPins} from '../owners/unified-desktop-contracts.js';
const source=readFileSync(new URL('../owners/desktop-task.js',import.meta.url),'utf8')
 .replace("'/daily/owners/unified-desktop-contracts.js'",JSON.stringify(new URL('../owners/unified-desktop-contracts.js',import.meta.url).href));
const {installDesktopTask}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));

test('a submission review reaches the header on receipt and retires synchronously on takeover or scope loss',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const element=()=>({children:[],isConnected:true,setAttribute(){},addEventListener(){},closest(){return null;},
  append(...items){this.children.push(...items);},remove(){this.isConnected=false;},replaceChildren(){this.children=[];}});
 const anchor=element(),doc={hidden:false,createElement:element};
 const actor={actorId:id(),effectiveUserId:id(),authenticatedSessionId:id(),contextRef:id(),assistantId:id(),conversationId:id(),privateAllowed:true};
 const state={taskReady:true,session:{workspaceId:id(),sessionId:id(),sessionEpoch:2,ownershipRevision:1,state:'assistantControlled'},
  surface:{surfaceId:id(),kind:'browser',sourceRevision:1},connected:true,generation:1,clientInstanceId:id()};
 let update;
 const model={snapshot:()=>structuredClone(state),subscribe:fn=>{update=fn;fn();return ()=>{};}};
 const render=[],origin='http://127.0.0.1:7831',taskId=id(),effectId=id();
 let gate;
 const api=async(_path,options)=>{
  const {request}=JSON.parse(options.body);
  const response={producerPin:unifiedDesktopConsumerPins['desktop-activity'],result:{
    schemaVersion:'1.0.0',operationId:request.operationId,sessionId:state.session.sessionId,assistantId:actor.assistantId,
    conversationId:actor.conversationId,workspaceId:state.session.workspaceId,sessionEpoch:2,ownershipRevision:state.session.ownershipRevision,
    status:'completed',origins:[origin],offeredSurfaceIds:[state.surface.surfaceId],reason:null,
    activity:{taskId,surfaceId:state.surface.surfaceId,sessionEpoch:2,state:'awaitingApproval',stepsRemaining:4,
     expiresAt:new Date(Date.now()+60000).toISOString(),observation:{revision:2},
     confirmation:{revision:2,effectId,method:'POST',url:origin+'/save',label:'Record'}}}};
  if(gate)await gate.promise;
  return response;
 };
 const task=installDesktopTask({model,api,scope:()=>actor,anchor,document:doc,onReview:value=>render.push(value)});
 t.after(()=>task.dispose());
 t.mock.timers.tick(101);await new Promise(resolve=>setImmediate(resolve));
 assert.equal(render.at(-1),true);
 const buttons=()=>anchor.children[0].children[0].children.filter(n=>n.className==='task-approve').length;
 assert.equal(buttons(),1);
 gate=Promise.withResolvers();t.mock.timers.tick(501);
 state.taskReady=false;update();
 assert.equal(render.at(-1),false);assert.equal(buttons(),0);
 state.taskReady=true;update();
 gate.resolve();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(buttons(),0,'an inspection from before the interruption cannot revive a review');
 gate=null;t.mock.timers.tick(101);await new Promise(resolve=>setImmediate(resolve));
 assert.equal(buttons(),1,'a new inspection is required after recovery');
 gate=Promise.withResolvers();t.mock.timers.tick(501);
 state.session.state='humanControlledActive';state.session.ownershipRevision++;update();
 assert.equal(render.at(-1),false);assert.equal(buttons(),0);
 gate.resolve();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(render.at(-1),false);assert.equal(buttons(),0);
 actor.privateAllowed=false;update();assert.equal(buttons(),0);
});

test('a refreshed view offers a read-only status check before asking for another task',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const element=tagName=>({tagName,children:[],isConnected:true,setAttribute(){},addEventListener(name,callback){this[name]=callback;},closest(){return null;},
  append(...items){this.children.push(...items);},remove(){this.isConnected=false;},replaceChildren(){this.children=[];}});
 const anchor=element(),doc={hidden:false,createElement:element};
 const actor={actorId:id(),effectiveUserId:id(),authenticatedSessionId:id(),contextRef:id(),assistantId:id(),conversationId:id(),privateAllowed:true};
 const state={taskReady:true,session:{workspaceId:id(),sessionId:id(),sessionEpoch:3,ownershipRevision:1,state:'paused'},
  surface:{surfaceId:id(),kind:'desktop',sourceRevision:1},connected:true,generation:1,clientInstanceId:id()};
 const model={snapshot:()=>structuredClone(state),subscribe:fn=>{fn();return ()=>{};}};
 let completed=false;
 const calls=[];
 const api=async(_path,options)=>{
  const {request}=JSON.parse(options.body);calls.push(request.operation);
  return {producerPin:unifiedDesktopConsumerPins['desktop-activity'],result:{
    schemaVersion:'1.0.0',operationId:request.operationId,sessionId:state.session.sessionId,assistantId:actor.assistantId,
    conversationId:actor.conversationId,workspaceId:state.session.workspaceId,sessionEpoch:3,ownershipRevision:1,
    status:completed?'completed':'unknown',origins:[],offeredSurfaceIds:[state.surface.surfaceId],
    reason:completed?'confirmed':'outcomeUnknown',activity:null}};
 };
 const task=installDesktopTask({model,api,scope:()=>actor,anchor,document:doc});t.after(()=>task.dispose());
 t.mock.timers.tick(101);await new Promise(resolve=>setImmediate(resolve));
 const content=anchor.children[0].children[0];
 const button=content.children.find(b=>b.textContent==='Check task result');
 assert.ok(button);
 assert.ok(!content.children.some(b=>b.tagName==='details'));
 t.mock.timers.tick(3000);await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(calls,['inspect']);
 button.click({isTrusted:false});assert.deepEqual(calls,['inspect']);
 completed=true;button.click({isTrusted:true});await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(calls,['inspect','inspect']);
 assert.ok(!content.children.some(b=>b.textContent==='Check task result'));
 assert.match(anchor.children[0].children[1].textContent,/confirmed/i);
});

test('a consumer can check a lost approval even when a control update arrived before its older reply',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const element=tagName=>({tagName,children:[],isConnected:true,setAttribute(){},addEventListener(name,callback){this[name]=callback;},closest(){return null;},
  append(...items){this.children.push(...items);},remove(){this.isConnected=false;},replaceChildren(){this.children=[];}});
 const anchor=element(),doc={hidden:false,createElement:element};
 const actor={actorId:id(),effectiveUserId:id(),authenticatedSessionId:id(),contextRef:id(),assistantId:id(),conversationId:id(),privateAllowed:true};
 const state={taskReady:true,session:{workspaceId:id(),sessionId:id(),sessionEpoch:3,ownershipRevision:1,state:'assistantControlled'},
  surface:{surfaceId:id(),kind:'browser',sourceRevision:1},connected:true,generation:1,clientInstanceId:id()};
 let update;
 const model={snapshot:()=>structuredClone(state),subscribe:fn=>{update=fn;fn();return ()=>{};}};
 const calls=[],gate=Promise.withResolvers(),url='https://example.invalid',taskId=id(),effectId=id();
 const api=async(_path,options)=>{
  const {request}=JSON.parse(options.body);calls.push(request);
  const result={schemaVersion:'1.0.0',operationId:request.operationId,sessionId:state.session.sessionId,assistantId:actor.assistantId,
   conversationId:actor.conversationId,workspaceId:state.session.workspaceId,sessionEpoch:3,ownershipRevision:state.session.ownershipRevision,
   status:'completed',origins:[url],offeredSurfaceIds:[state.surface.surfaceId],reason:null,activity:null};
  if(request.operation==='inspect')result.activity={taskId,surfaceId:state.surface.surfaceId,sessionEpoch:3,state:'awaitingApproval',stepsRemaining:3,
   expiresAt:new Date(Date.now()+60000).toISOString(),observation:{revision:2},confirmation:{revision:2,effectId,method:'POST',url:url+'/record',label:'Record'}};
  if(request.operation==='approve')await gate.promise;
  return {producerPin:unifiedDesktopConsumerPins['desktop-activity'],result};
 };
 const task=installDesktopTask({model,api,scope:()=>actor,anchor,document:doc});t.after(()=>task.dispose());
 t.mock.timers.tick(101);await new Promise(resolve=>setImmediate(resolve));
 const content=anchor.children[0].children[0],button=name=>content.children.find(b=>b.textContent===name);
 button('Approve submission').click({isTrusted:true});
 state.session.ownershipRevision=2;state.session.state='paused';state.taskReady=false;update();gate.resolve();
 await new Promise(resolve=>setImmediate(resolve));
 assert.ok(!button('Approve submission'));
 const check=button('Check task result');assert.ok(check);
 check.click({isTrusted:true});await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(calls.map(c=>c.operation),['inspect','approve','resolve']);
 assert.equal(calls[2].payload.targetOperationId,calls[1].operationId);
});
