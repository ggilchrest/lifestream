import test from 'node:test';
import assert from 'node:assert/strict';
import {scene,settle,id} from './fixtures/daily-owners.mjs';

test('actual daily history owner renders current feedback and changes it through ordinary message operation',async()=>{
 const entry={conversationId:id(5),effectiveUserId:id(1),actorId:id(1),createdAt:'2026-10-14T00:00:00Z',entryId:id(20),turnId:id(21),revision:1,order:1,speaker:'assistant',modality:'text',state:'completed',content:{state:'retained',text:'Synthetic cancellation'}};
 const f=await scene({retentionEnabled:true,entries:[entry]});let view={entryId:entry.entryId,emoji:null,correction:null,revision:0};
 try{
  f.setRequestHook((path,options)=>{if(!['/api/runtime/v1/conversations/message','/api/runtime/v1/conversations/reactions'].includes(path))return null;const body=JSON.parse(options.body);if(body.operation==='inspect')return {handled:true,value:{producerPin:f.pins['conversation-history'],ratings:[]}};if(body.operation==='inspectReactions'){assert.deepEqual(body.entryIds,[entry.entryId]);return {handled:true,value:{producerPin:f.pins['conversation-history'],reactions:[view]}};}assert.equal(body.entryId,entry.entryId);assert.equal(body.expectedFeedbackRevision,view.revision);view={...view,[body.operation==='react'?'emoji':'correction']:body.value,revision:view.revision+1};return {handled:true,value:{producerPin:f.pins['conversation-history'],reaction:view}};});
  await f.shell.history.refresh();await settle();let controls=f.room.timelineAnchor.querySelector('.message-reactions');assert.ok(controls);const emoji=controls.querySelector('[aria-label="Your emoji"]');emoji.value='\u{1F469}\u{1F3FD}\u200D\u{1F4BB}';await controls.querySelectorAll('button').find(b=>b.textContent==='Save emoji').onclick({isTrusted:true});await settle();assert.equal(view.emoji,emoji.value);
  controls=f.room.timelineAnchor.querySelector('.message-reactions');assert.ok(controls);assert.equal(controls.querySelector('[aria-label="Your emoji"]').value,view.emoji);const note=controls.querySelector('[aria-label="Explain or correct the feedback"]');note.value='I was looking forward to it.';await controls.querySelectorAll('button').find(b=>b.textContent==='Save explanation').onclick({isTrusted:true});await settle();
  controls=f.room.timelineAnchor.querySelector('.message-reactions');await controls.querySelectorAll('button').find(b=>b.textContent==='Clear emoji').onclick({isTrusted:true});await settle();assert.equal(view.emoji,null);assert.equal(view.correction,note.value);
 }finally{await f.close();}
});
import {validReactionView} from '../owners/message-reactions.js';

test('recovered feedback honestly marks only the withheld component in ordinary daily history',async()=>{
 const entry={conversationId:id(5),effectiveUserId:id(1),actorId:id(1),createdAt:'2026-10-14T00:00:00Z',entryId:id(20),turnId:id(21),revision:1,order:1,speaker:'assistant',modality:'text',state:'completed',content:{state:'retained',text:'Synthetic retained suggestion'}};
 const f=await scene({retentionEnabled:true,entries:[entry]});const view={entryId:entry.entryId,emoji:null,correction:'Synthetic current explanation',revision:7,withheld:['emoji']};
 try{
  assert.equal(validReactionView(view),true);assert.equal(validReactionView({...view,withheld:['emoji','emoji']}),false);assert.equal(validReactionView({...view,emoji:'\u{1F914}'}),false);
  f.setRequestHook((path,options)=>{if(path!=='/api/runtime/v1/conversations/reactions')return null;const body=JSON.parse(options.body);assert.equal(body.operation,'inspectReactions');return {handled:true,value:{producerPin:f.pins['conversation-history'],reactions:[view]}};});
  await f.shell.history.refresh();await settle();const controls=f.room.timelineAnchor.querySelector('.message-reactions');assert.ok(controls);assert.match(controls.querySelector('p').textContent,/emoji unavailable after recovery/);assert.equal(controls.querySelector('[aria-label="Explain or correct the feedback"]').value,view.correction);
 }finally{await f.close();}
});
