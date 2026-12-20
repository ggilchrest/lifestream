import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createMobileHistory} from '../web/conversation-history.js';
import {unifiedDesktopConsumerPins} from '../../daily-web/owners/unified-desktop-contracts.js';
const pin=unifiedDesktopConsumerPins['conversation-history'];
test('mobile history admits current reaction, updates and reopens exact emoji; rejects retired scope',async()=>{
 const principalId=randomUUID(),assistantId=randomUUID(),conversationId=randomUUID(),entryId=randomUUID(),identity={principalId,assistantId},summary={effectiveUserId:principalId,assistantId,conversationId,title:'Synthetic',revision:1};let live=true,writes=0;
 const entry={entryId,conversationId,effectiveUserId:principalId,actorId:principalId,speaker:'assistant',modality:'voice',state:'completed',revision:1,content:{state:'retained',text:'Synthetic'}};let reaction={entryId,emoji:null,correction:null,revision:0};
 const api=async(path,body)=>{if(path.endsWith('session-context'))return {revision:1,ended:false,selectedConversation:summary};if(path.endsWith('/reactions')){if(body.operation==='inspectReactions')return {producerPin:pin,reactions:[reaction]};writes++;assert.equal(body.expectedFeedbackRevision,reaction.revision);reaction={...reaction,[body.operation==='react'?'emoji':'correction']:body.value,revision:reaction.revision+1};return {producerPin:pin,reaction};}assert.equal(body.request.operation,'page');return {producerPin:pin,result:{conversationId,entries:[entry],nextCursor:null}};};
 const history=createMobileHistory({api,owner:()=>live?identity:null,current:value=>live&&value===identity,id:randomUUID});let saved=(await history.readSelected()).entries[0];const emoji='\u{1F469}\u{1F3FD}\u200D\u{1F4BB}';await history.changeReaction(saved,'react',emoji);saved=(await history.readSelected()).entries[0];assert.equal(saved.reaction.emoji,emoji);await history.changeReaction(saved,'correctReaction','Bad timing');saved=(await history.readSelected()).entries[0];await history.changeReaction(saved,'react',null);saved=(await history.readSelected()).entries[0];assert.equal(saved.reaction.emoji,null);assert.equal(saved.reaction.correction,'Bad timing');live=false;await assert.rejects(history.changeReaction(saved,'react',emoji),/changed/);assert.equal(writes,3);
});
