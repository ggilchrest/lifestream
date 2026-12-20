import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const start=source.indexOf('async function readWorkspace('),end=source.indexOf('\nasync function loadWorkspace(',start);assert(start>=0&&end>start);
const actual=source.slice(start,end);
test('actual Daily chooser reads ordinary context directly and propagates real denials without admin401 fallback',async()=>{const calls=[],api=async path=>{calls.push(path);return {source:'actual'};},read=runInNewContext('('+actual+')',{api,encodeURIComponent});await read('/api/admin/v1/assistants');await read('/api/admin/v1/assistants/synthetic-id','synthetic-id');assert.deepEqual(calls,['/api/runtime/v1/daily-context','/api/runtime/v1/daily-context?assistantId=synthetic-id']);const denied=Object.assign(Error('Actual denial'),{status:401}),reject=runInNewContext('('+actual+')',{api:async()=>{throw denied;},encodeURIComponent});await assert.rejects(reject('/api/admin/v1/assistants'),error=>error===denied);});

const setupStart=source.indexOf('async function openSessionSetupSettings('),setupEnd=source.indexOf("\nwindow.addEventListener('lifestream-open-session-settings'",setupStart);assert(setupStart>=0&&setupEnd>setupStart);
const actualSetup=source.slice(setupStart,setupEnd);
test('actual setup navigation opens existing dialog while privacy is protected without private search scope',async()=>{
 const session={principalId:'actor',sessionId:'session'},envelope={context:{actorId:'actor',authenticatedSessionId:'session'}};let opens=0,focus=0,scroll=0;const dialog={open:false},choice={disabled:false,focus(){focus++;}},panel={isConnected:true,hidden:false,scrollIntoView(){scroll++;}},auth={session},controller={read:()=>envelope,readScopeState:()=>({phase:'ready',busy:false})};
 const open=runInNewContext('('+actualSetup+')',{auth,contextOwner:controller,settingsNavigation:{async open(){opens++;dialog.open=true;return false;}},settingsDialog:dialog,$:id=>id==='session-context-panel'?panel:choice});
 await open();assert.equal(opens,1);assert.equal(focus,1);assert.equal(scroll,1,'Existing Settings opens even though protected private search returns false');
 let release;dialog.open=false;const changing=runInNewContext('('+actualSetup+')',{auth,contextOwner:controller,settingsNavigation:{async open(){await new Promise(r=>release=r);dialog.open=true;}},settingsDialog:dialog,$:()=>{throw Error('No old-owner focus after auth change');}});const pending=changing();auth.session={...session,sessionId:'different'};release();await pending;assert.equal(focus,1);
});
