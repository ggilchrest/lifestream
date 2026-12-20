import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isPersonalDailyPersistentSession,personalDailySessionDeadline,personalDailySessionCurrent,personalDailySessionKey,personalDailySessionExpiryDelay} from '../owners/personal-session-policy.js';
const policy=()=>({schemaVersion:'personal-daily-session-policy/1',scope:'installationOwner',expiration:'untilRevoked',windowFocusRequired:false});
const session=()=>({owner:true,principalId:'00000000-0000-4000-8000-000000000001',sessionId:'00000000-0000-4000-8000-000000000002',adminExpiresAt:null,sessionPolicy:policy()});
test('only the exact owned server tag admits no expiry over long elapsed time; serialization never contains a fake date or Infinity',()=>{
 const s=session();for(const now of [0,Date.now(),Date.now()+86400000*36500,8640000000000000]){assert.equal(personalDailySessionCurrent(s,now),true);assert.equal(personalDailySessionDeadline(s),null);assert.equal(personalDailySessionExpiryDelay(s,now),null);assert.equal(personalDailySessionKey(s),'untilRevoked');}
 assert.equal(personalDailySessionCurrent(s,NaN),false);assert.equal(JSON.parse(JSON.stringify(s)).adminExpiresAt,null);assert(!JSON.stringify(s).includes('Infinity'));
 const reload=JSON.parse(JSON.stringify(s));assert.equal(isPersonalDailyPersistentSession(reload),true);reload.owner=false;assert.equal(personalDailySessionCurrent(reload),false);
});
test('untagged null, member/foreign/inherited/getter/extra/malformed policy cannot borrow persistence',()=>{
 for(const change of [s=>delete s.sessionPolicy,s=>s.owner=false,s=>delete s.owner,s=>s.principalId='foreign',s=>s.sessionId='',s=>s.adminExpiresAt='2099-01-01T00:00:00Z',s=>s.sessionPolicy.scope='other',s=>s.sessionPolicy.expiration='forever',s=>s.sessionPolicy.windowFocusRequired=true,s=>s.sessionPolicy.extra=true,s=>Object.defineProperty(s.sessionPolicy,'scope',{get(){throw Error('Must not invoke');}}),s=>Object.setPrototypeOf(s,{sessionPolicy:s.sessionPolicy})&&delete s.sessionPolicy]){const s=session();change(s);assert.equal(isPersonalDailyPersistentSession(s),false);assert.equal(personalDailySessionCurrent(s),false);}
 const s=session();s.adminExpiresAt=null;delete s.sessionPolicy;assert.equal(personalDailySessionExpiryDelay(s),0);
});
test('absent policy preserves exact finite default boundary and default identity can never inherit the owner tag',()=>{
 const s={adminExpiresAt:'2030-01-01T00:00:00Z'};const end=Date.parse(s.adminExpiresAt);assert.equal(personalDailySessionCurrent(s,end-1),true);assert.equal(personalDailySessionCurrent(s,end),false);assert.equal(personalDailySessionExpiryDelay(s,end-25),25);assert.equal(personalDailySessionDeadline(s),end);assert.equal(isPersonalDailyPersistentSession(s),false);
});
test('Daily module ordering retains classic authentication/context/transport before audience and app; no new automatic transport',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');const scripts=[...html.matchAll(/<script([^>]*)src="([^"]+)"/g)].map(m=>({attributes:m[1],src:m[2]}));
 const names=['/daily/owners/auth.js','/daily/owners/session-context.js','/daily/owners/authority-transport.js','/daily/owners/audience.js','/daily/owners/mobile-privacy-access.js','/daily/app.js'];assert.deepEqual(scripts.map(s=>s.src),names);
 assert(scripts.slice(0,3).every(s=>!s.attributes.includes('module')));assert(scripts.slice(3).every(s=>s.attributes.includes('type="module"')&&!s.attributes.includes('async')));
 const helper=readFileSync(new URL('../owners/personal-session-policy.js',import.meta.url),'utf8');assert.doesNotMatch(helper,/fetch\(|localStorage|sessionStorage|setTimeout\(|setInterval\(/);
});
