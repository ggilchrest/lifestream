import test from 'node:test';import assert from 'node:assert/strict';import {scene,settle,id} from './fixtures/daily-owners.mjs';
test('original History content retirement fences old reads while preserving catalog, drafts and pending mutation',async()=>{
 const body='Synthetic cached saved body',row={conversationId:id(5),effectiveUserId:id(1),actorId:id(1),createdAt:'2026-10-14T00:00:00Z',entryId:id(20),turnId:id(21),order:1,speaker:'human',modality:'text',state:'completed',content:{state:'retained',text:body}};
 const f=await scene({retentionEnabled:true,entries:[row]});let oldPageRelease,newPageRelease,oldSearchRelease;
 try{
  const h=f.shell.history;h.writeDraft('Unsent A',7);await f.select(9);h.writeDraft('Unsent B',9);await f.select(5);
  const wrap=result=>({handled:true,value:{producerPin:f.pins['conversation-history'],result:{schemaVersion:'1.0.0',...result},limitations:[]}}),page=content=>wrap({conversationId:id(5),contextGeneration:1,eventSequence:1,entries:[{...row,content}],nextCursor:null,previousCursor:null}),search=()=>wrap({state:'available',results:[{conversationId:id(5),entryId:id(20),excerpt:body,occurredAt:row.createdAt}],nextCursor:null});let pages=0,holdSearch=false;
  f.setRequestHook((path,options)=>{
   if(path!=='/api/runtime/v1/conversations')return null;const req=JSON.parse(options.body).request;
   if(req.operation==='read'){assert([id(5),id(9)].includes(req.payload.conversationId));return wrap({conversationId:req.payload.conversationId,assistantId:id(4),effectiveUserId:id(1),title:'Synthetic',revision:1,archived:false,pinned:false});}
   if(req.operation==='rename')return wrap({operationId:req.operationId,status:'unknown'});
   if(req.operation==='getOperation')return wrap({operationId:req.payload.targetOperationId,status:'completed'});
   if(req.operation==='search')return holdSearch?new Promise(r=>oldSearchRelease=()=>r(search())):search();
   if(req.operation==='page'){pages++;if(pages>2)return null;return new Promise(r=>{if(pages===1)oldPageRelease=()=>r(page({state:'retained',text:body}));else newPageRelease=()=>r(page({state:'unavailable'}));});}
   return null;
  });
  await h.search('synthetic');assert.equal(h.snapshot().search.results[0].excerpt,body);assert.equal(await h.mutate('rename',id(5),'Pending rename'),false);assert.equal(h.snapshot().pending,true);
  holdSearch=true;const oldPage=h.loadTimeline().catch(e=>e),oldSearch=h.search('old query').catch(e=>e);await settle();assert.equal(h.readTimelineState().loading,true);const before=h.snapshot();
  h.retireRenderedContent();const retired=h.snapshot();assert.equal(retired.selected.conversationId,id(5));assert.equal(retired.generation,before.generation);assert.deepEqual(retired.lists,before.lists);assert.deepEqual(retired.cursors,before.cursors);assert.equal(retired.pending,true);assert.equal(retired.entries.length,0);assert.equal(retired.search,null);assert.equal(retired.timelineLoading,false);assert.equal(h.readDraft().text,'Unsent A');
  h.restoreDisplay();assert(!JSON.stringify(h.snapshot()).includes(body),'ordinary display restoration cannot recover retired cached text');
  const latest=h.loadTimeline();await settle();assert.equal(h.readTimelineState().loading,true);oldPageRelease();oldSearchRelease();assert.equal((await oldPage).stale,true);assert.equal((await oldSearch).stale,true);assert.equal(h.readTimelineState().loading,true,'old read finally cannot unlock the newer loading request');assert(!JSON.stringify(h.snapshot()).includes(body));
  newPageRelease();await latest;assert.equal(h.readTimelineState().loading,false);assert(h.snapshot().entries.every(e=>e.content.state!=='retained'));assert.equal(h.snapshot().search,null);assert.equal(h.snapshot().pending,true);
  await h.reconcile();assert.equal(h.snapshot().pending,false);const switching=f.select(9);await settle();const preserve=f.doc.querySelector('[data-settings-draft-action="preserve"]');assert(preserve,'original unsent-draft guard must require its explicit keep-draft choice');preserve.dispatchEvent(new Event('click'));await switching;assert.equal(h.readDraft().text,'Unsent B');
 }finally{oldPageRelease?.();newPageRelease?.();oldSearchRelease?.();await f.close();}
});
