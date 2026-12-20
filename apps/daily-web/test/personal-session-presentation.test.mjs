import test from 'node:test';
import assert from 'node:assert/strict';
import {scene,settle} from './fixtures/daily-owners.mjs';
test('fresh and reloaded exact-tag documents initialize the original renderer without a finite expiry or OS focus; hiding is only view retirement',async()=>{
 for(let reload=0;reload<2;reload++){
  const f=await scene({persistent:true});try{
   const session=f.win.lifestreamAuth.session;f.doc.hasFocus=()=>false;assert.equal(session.adminExpiresAt,null);assert.equal(f.room.presentation.readDisplayState().initialized,true);
   const before=f.calls.length;f.doc.hidden=true;f.doc.dispatchEvent(new Event('visibilitychange'));await settle();assert.equal(f.win.lifestreamAuth.session,session);assert.equal(session.adminExpiresAt,null);
   f.doc.hidden=false;f.doc.dispatchEvent(new Event('visibilitychange'));await settle();assert.equal(f.win.lifestreamAuth.session,session);
   assert.equal(f.calls.slice(before).some(c=>/sign-in|personal-session|ct-browser-owner/.test(c.path)),false,'Visibility changes never create authentication, Unlock or CT requests');
  }finally{await f.close();}
 }
});
