import {fork} from 'node:child_process';
import {once} from 'node:events';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {authorProfile} from './assistant-authoring-checks.mjs';

const data={account:{operator:'owner',viewer:'second'},profile:{name:'Fixture',persona:'concise'}};
test('a second sign-in reads the reviewed profile, private voice and appearance after rollback',async()=>{
 const result=await authorProfile(data);
 assert.equal(result.profiles,5);
 assert.equal(result.inference,'fixture');
 assert.equal(result.previewCalls,1);
 assert.equal(result.sharedResources,0);
 assert.equal(result.checks.length,14);
});


test('standalone speech retires old playback and memory across correction, forgetting and mixed company',{timeout:45000},async t=>{
 const child=fork(new URL('./assistant-qualification-host.mjs',import.meta.url),[],{
   execArgv:['--experimental-transform-types'],stdio:['ignore','ignore','ignore','ipc']});
 const exit=once(child,'exit');
 t.after(()=>{if(child.exitCode===null&&!child.killed)child.kill();});
 const result=once(child,'message',{signal:AbortSignal.timeout(35000)});
 child.send({op:'spoken',id:'standalone',data});
 const [reply]=await result;
 child.disconnect();
 assert.equal((await exit)[0],0);
 assert.equal(reply.error,undefined);
 assert.equal(reply.result.checks.length,10);
 assert.equal(reply.result.turns,7);
 assert.equal(reply.result.restarts,2);
 assert.equal(reply.result.lateFrames,0);
 assert.equal(reply.result.privateRecallOnShared,false);
 assert.equal(reply.result.oldPreferenceAfterCorrection,false);
});
