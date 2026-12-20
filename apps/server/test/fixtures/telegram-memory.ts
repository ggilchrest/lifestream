// Shared synthetic Telegram memory fixture. Each caller still starts its own
// application, database, authenticated identities, pairing and cancellation state.
import assert from 'node:assert/strict';
import type {TestContext} from 'node:test';
import {randomBytes} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Database,TelegramPairingRepository} from '@lifestream/storage-sqlite';
import {FixtureInferenceProvider} from '@lifestream/runtime/inference/fixture';
import type {InferenceRequest} from '@lifestream/runtime/inference';
import type {TelegramMessage} from '../../src/channels/telegram-api.ts';
import {createLifestreamServer,type TelegramHostOptions} from '../../src/index.ts';
import {loadProfile} from '../../src/config/loader.ts';
export const wait=async(fn:()=>boolean|Promise<boolean>)=>{for(let n=0;n<200;n++){if(await fn())return;await new Promise(r=>setTimeout(r,50));}throw Error('Telegram memory observation timed out');};
export async function telegramMemoryFixture(t:TestContext){
 const root=await mkdtemp(join(tmpdir(),'ls-telegram-memory-'));t.after(()=>rm(root,{recursive:true,force:true}));const original=FixtureInferenceProvider.prototype.generate,requests:InferenceRequest[]=[],sent:{chat:string;text:string}[]=[];let heldStarted=false,heldAborted=false;
 FixtureInferenceProvider.prototype.generate=async function*(request,call){requests.push(request);if(request.scope.sessionId==='automatic-memory-worker'){const source=JSON.parse(request.sections.at(-1)!.content).source;yield {kind:'text',text:JSON.stringify({version:2,items:source==='My bicycle code word is amber maple.'?[{key:'bicycle.code_word',kind:'preference',quote:source,meaning:source,stance:'assertion',uncertainty:[],relevance:'Useful attributed synthetic context',dependencies:[]}]:[]})};yield {kind:'done'};return;}
 const prompt=request.sections.at(-1)!.content;if(prompt.includes('Hold this reply')){heldStarted=true;await new Promise<void>(resolve=>call.signal.addEventListener('abort',()=>{heldAborted=true;resolve();},{once:true}));yield {kind:'text',text:'LATE_PRIVATE_CONTENT'};yield {kind:'done'};return;}
 yield {kind:'text',text:request.sections.find(s=>s.kind==='preparedMemory')?.content.includes('amber maple')?'Your bicycle code word is amber maple.':'No retained bicycle detail is available.'};yield {kind:'done'};
 };t.after(()=>{FixtureInferenceProvider.prototype.generate=original;});
 const config=loadProfile('test');config.authority.authentication='local-password';config.storage={databasePath:join(root,'state.sqlite'),artifactDirectory:join(root,'artifacts')};const installerToken=randomBytes(32).toString('hex'),password=randomBytes(24).toString('hex');let inbox:TelegramMessage[]=[],seq=0;
 const telegram:TelegramHostOptions={botId:'9999',token:()=>undefined,enabled:()=>true,transport:{verify:async()=>{},updates:async offset=>{const messages=inbox;inbox=[];return {messages,nextOffset:Math.max(offset,...messages.map(m=>m.updateId+1))};},send:async(chat,text)=>{sent.push({chat,text});return {status:'accepted',messageId:sent.length};}}},options={config,telegram,localAuth:{stateDirectory:join(root,'safety'),installerToken},audiencePrivacy:{sourceIds:[]}};
 let app=createLifestreamServer(options);await app.start();t.after(()=>app.shutdown());let base='http://127.0.0.1:'+app.address().port;const headers:Record<string,string>={'content-type':'application/json'};
 const request=async(path:string,body?:unknown)=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...headers,origin:base},...(body===undefined?{}:{body:JSON.stringify(body)})}),result=await r.json();assert.ok(r.ok,JSON.stringify(result));if(r.headers.get('set-cookie'))headers.cookie=r.headers.get('set-cookie')!.split(';')[0]!;if(result.session)headers['x-lifestream-csrf']=result.session.csrfToken;return result;};
 const setup=await request('/api/auth/v1/setup',{username:'owner',password,installerToken}),ownerId=setup.session.principalId;await request('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession'});await request('/api/runtime/v1/audience',{mode:'solo',seconds:300});
 const assistant=await request('/api/admin/v1/assistants',{displayName:'Synthetic channel memory'}),assistantId=assistant.assistantId;await request(`/api/admin/v1/assistants/${assistantId}/activate`,{profileId:assistant.profile.profileId,expectedActiveRevision:null});const rel=(await request(`/api/admin/v1/assistants/${assistantId}/relationships`,{})).relationship;
 const db=new Database({path:config.storage.databasePath});t.after(()=>db.close());const pairs=new TelegramPairingRepository(db),pair=async(principalId:string,chatId:string)=>{const sub=(await request('/api/runtime/v1/channel-subscriptions?assistantId='+assistantId,{operation:'create',principalId,channel:'telegram',label:'Synthetic '+chatId,requestedConversations:true,requestedAlerts:false})).subscriptions.find((s:{principalId:string})=>s.principalId===principalId);const i=pairs.issue(assistantId,sub.id,principalId,sub.revision,'9999');pairs.claim('9999',i.challenge,{chatId,userId:chatId,privateChat:true,isBot:false,sentAt:Date.now()});const c=pairs.inspect(assistantId,sub.id,principalId),p=pairs.confirm(assistantId,sub.id,principalId,c.revision,c.claimId!);pairs.enable(assistantId,sub.id,principalId,p.revision,true,false);};
 await pair(ownerId,'1234');const member=(await request('/api/auth/v1/accounts',{username:'member',password})).account;const accounts=await request('/api/auth/v1/accounts'),memberId=member?.principalId??accounts.accounts.find((a:{username:string})=>a.username==='member').principalId;await pair(memberId,'5678');
 const enqueue=(text:string,chat='1234')=>{const updateId=++seq;inbox.push({updateId,messageId:updateId,chatId:chat,userId:chat,sentAt:Date.now(),text});return updateId;};
 const say=async(text:string,chat='1234')=>{const count=sent.length;enqueue(text,chat);await wait(()=>sent.length>count);return sent.at(-1)!.text;};
 return {headers,password,ownerId,memberId,assistantId,rel,db,requests,sent,request,enqueue,say,
  get base(){return base;},
  get heldStarted(){return heldStarted;},
  get heldAborted(){return heldAborted;},
  async restart(){const port=app.address().port;await app.shutdown();app=createLifestreamServer({...options,port});await app.start();base='http://127.0.0.1:'+app.address().port;}
 };
}
