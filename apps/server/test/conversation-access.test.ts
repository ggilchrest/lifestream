import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {bindConversationTurn,selectedHistoryBoundary} from '../src/runtime/conversation-access.ts';

function fixture(){
 const actor={sessionId:randomUUID(),principalId:randomUUID()},id=randomUUID(),assistantId=randomUUID();
 const state={manage:false,chat:true,current:true,admit:true,assistantId,selected:id,fullReads:0,
  reads:0,checks:0,policy:'policy-1' as string|null,fingerprint:'content-1',sweeps:0,change:()=>{}};
 const current=()=>{state.checks++;return state.current;};
 const scope={authorityCurrent:current,actorId:actor.principalId,effectiveUserId:actor.principalId};
 const boundary={boundary(actual:unknown,assistant:string){
  assert.equal(actual,scope);assert.equal(assistant,assistantId);
  if(!current())throw Error('No grant');return state.policy;
 }};
 const access={
  auth:{canUseAssistant:()=>state.manage,hasConversationGrant:()=>state.chat},
  scope,current,
  database:{connection:{prepare:()=>({get:(session:string)=>session===actor.sessionId?{conversation_id:state.selected}:null})}},
  authorizeSelection(key:string,chat:string){
   return state.admit&&access.repository.assistantForConversation(scope as typeof access.scope,chat)===key&&current();
  },
  repository:{
   read(){state.fullReads++;return {assistantId:state.assistantId};},
   assistantForConversation(actual:unknown,key:string){
    assert.equal(actual,scope);assert.equal(key,id);state.reads++;
    if(!current())throw Error('Withdrawn');state.change();return state.assistantId;
   },
   contentBoundary(actual:unknown,key:string){
    assert.equal(actual,scope);assert.equal(key,id);state.sweeps++;
    if(!current())throw Error('Withdrawn');state.change();return state.fingerprint;
   }
  }
 } as unknown as Parameters<typeof bindConversationTurn>[0];
 return {actor:actor as Parameters<typeof bindConversationTurn>[1],id,assistantId,state,boundary,access};
}

for(const grant of ['chat','manage'])test(grant+' keeps one selected conversation and reads only catalog identity at use',()=>{
 const {access,actor,state,id,assistantId}=fixture();
 state.manage=grant==='manage';
 const turn=bindConversationTurn(access,actor,assistantId,id);
 assert.equal(turn.chatOnly,!state.manage);
 assert.equal(turn.current(),true);assert.equal(state.fullReads,0);assert.equal(state.reads,1);
 state.current=false;assert.equal(turn.current(),false);state.current=true;
 state.admit=false;assert.equal(turn.current(),false);state.admit=true;
 state.assistantId=randomUUID();assert.equal(turn.current(),false);state.assistantId=assistantId;
 state.change=()=>{state.current=false;};assert.equal(turn.current(),false);state.current=true;
 state.change=()=>{state.selected=randomUUID();};assert.equal(turn.current(),false);state.selected=id;
 state.change=()=>{state.manage=!state.manage;};assert.equal(turn.current(),false);
 state.change=()=>{};assert.equal(turn.current(),false);
});
test('a denied binding cannot become a grant on the next callback',()=>{
 const {access,actor,state,id,assistantId}=fixture();state.chat=false;
 const turn=bindConversationTurn(access,actor,assistantId,id);state.chat=true;
 assert.equal(turn.current(),false);
});
test('one content sweep retains the original policy and content fingerprint and rechecks access after reading',()=>{
 const {access,id,state,assistantId,boundary}=fixture();
 const read=()=>selectedHistoryBoundary({access,conversationId:id},assistantId,()=>boundary);
 assert.deepEqual(read(),[JSON.stringify(['policy-1','content-1']),'content-1']);assert.equal(state.sweeps,1);
 state.fingerprint='content-2';assert.deepEqual(read(),[JSON.stringify(['policy-1','content-2']),'content-2']);
 assert.equal(state.sweeps,2);
 assert.deepEqual(selectedHistoryBoundary({access,conversationId:id},assistantId,()=>undefined),[null,'content-2']);
 state.policy=null;assert.throws(read);state.policy='policy-3';
 state.change=()=>{state.current=false;};assert.throws(read);state.current=true;
 let original=true;
 state.change=()=>{original=false;};
 assert.throws(()=>selectedHistoryBoundary({access,conversationId:id},assistantId,()=>original?boundary:undefined));
});


test('one selected turn admits delivery only for the original owner, session, conversation and Assistant',()=>{
 const {access,actor,state,id,assistantId}=fixture();
 const turn=bindConversationTurn(access,actor,assistantId,id);
 const current=(owner=access,session=actor.sessionId,chat=id,assistant=assistantId)=>
  turn.deliveryCurrent(owner,session,chat,assistant);
 assert.ok(current());
 assert.equal(current({...access}),false);assert.equal(current(access,randomUUID()),false);
 assert.equal(current(access,actor.sessionId,randomUUID()),false);
 assert.equal(current(access,actor.sessionId,id,randomUUID()),false);
 state.admit=false;assert.equal(current(),false);
});

test('one voice connection can reuse a live reader, never a prior verdict',async()=>{
 const {VoiceReaders,voiceGuard}=await import('../src/runtime/conversation-access.ts');
 const {access,actor,state}=fixture();
 const readers=new VoiceReaders<typeof access>();
 const context=Object.freeze({...actor,contextRef:randomUUID(),effectiveContext:{
  actorId:actor.principalId,effectiveUserId:actor.principalId,generation:2,authenticatedSessionId:actor.sessionId,
  authorityRevision:1,installationId:randomUUID()
 }}) as typeof actor;
 const scope={...access.scope,contextGeneration:2};
 let opened=0;
 const open=()=>{opened++;return {...access,scope};};
 const get=(who=context,account=context)=>readers.select(who,account,access.auth,access.database,access.repository,open);
 const first=get(),checked=state.checks;
 assert.equal(get(),first);assert.ok(state.checks>checked);assert.equal(opened,1);
 assert.notEqual(get(Object.freeze({...context})),first);
 state.current=false;
 assert.throws(()=>get(),/no longer current/);
 state.current=true;
 const next=get();assert.notEqual(next,first);
 assert.notEqual(get(context,Object.freeze({...context,contextRef:randomUUID()})),next);
 for(const changes of [{effectiveUserId:randomUUID()},{authorityRevision:9},{generation:99},{installationId:randomUUID()}])
  assert.notEqual(get(context,Object.freeze({...context,effectiveContext:{...context.effectiveContext!,...changes}})),next);
 const check=()=>state.current;
 const before=voiceGuard(next,'same',check);
 assert.equal(voiceGuard(next,'same',()=>state.current),before);
 assert.notEqual(voiceGuard(next,'other',()=>state.current),before);
 assert.notEqual(voiceGuard(first,'same',()=>state.current),before);
 state.current=false;assert.equal(before(),false);
});
