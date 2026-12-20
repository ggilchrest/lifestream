import test from 'node:test';
import assert from 'node:assert/strict';
import {scene,settle} from './fixtures/bootstrap-context-draft-owner-join.mjs';
test('joined Daily phone preserves visible session on stream outage; authoritative Lock still protects',async()=>{
 const f=await scene({retentionEnabled:true,bootstrapCurrencyBeforeRoom:true,endpointClass:'personalCompanion'});let currency;
 try{currency=await f.joinCurrencyOwners();assert.equal(f.doc.documentElement.dataset.audienceProtected,'false');currency.disconnect();await settle();assert.equal(f.doc.documentElement.dataset.audienceProtected,'false','A connection error is not a phone session withdrawal');currency.emit({revision:2,privateAllowed:false,personalSessionState:'locked',personalSessionId:null});await settle();assert.equal(f.doc.documentElement.dataset.audienceProtected,'true','An actual locked server snapshot withdraws private display');}
 finally{currency?.close();await f.close();}
});
