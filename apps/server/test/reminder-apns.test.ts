import test from 'node:test';
import assert from 'node:assert/strict';
import { connect, createServer } from 'node:http2';
import { generateKeyPairSync, verify, randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { apnsNotification,createApns } from '../src/composition/reminder-apns.ts';

test('APNs v1 signs HTTP/2 requests, sends the native action category and retries transient failures', async t => {
  const dir=mkdtempSync(join(tmpdir(),'push-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'P-256'});
  const signingKeyPath=join(dir,'fixture.p8');
  writeFileSync(signingKeyPath,privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600});
  const config={environment:'sandbox' as const,topic:'org.example.fixture',teamId:'AAAAAAAAAA',keyId:'BBBBBBBBBB',signingKeyPath};
  const server=createServer();
  const requests:{headers:Record<string,unknown>,body:any}[]=[];
  let status=200;
  server.on('stream',(stream,headers)=>{
    let raw='';
    stream.setEncoding('utf8');
    stream.on('data',chunk=>{raw+=chunk;});
    stream.on('end',()=>{
      requests.push({headers,body:JSON.parse(raw)});
      stream.respond({':status':status});stream.end();
    });
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  const address=server.address();assert(address && typeof address==='object');
  const push=createApns(config,authority=>{
    assert.equal(authority,'https://api.sandbox.push.apple.com');
    return connect('http://127.0.0.1:'+address.port);
  });
  const key=randomUUID()+'/1',token='01'.repeat(32),signal=new AbortController().signal;
  const alert={version:1 as const,kind:'reminder' as const,key},resolved={...alert,kind:'resolved' as const};
  assert.equal(await push.send(token,alert,signal),'accepted');
  assert.equal(await push.send(token,resolved,signal),'accepted');
  const [first,second]=requests;
  assert.deepEqual(first!.body,{aps:{alert:{title:'Reminder',body:'You have a reminder.'},category:'LIFESTREAM_REMINDER_V1','mutable-content':1},lifestream:alert});
  assert.deepEqual(second!.body,{aps:{'content-available':1},lifestream:resolved});
  assert.equal(first!.headers[':path'],'/3/device/'+token);
  assert.equal(first!.headers['apns-topic'],config.topic);
  for(const notice of [first!,second!]){
    const expiration=Number(notice.headers['apns-expiration']);
    assert.ok(Number.isSafeInteger(expiration)&&expiration>Math.floor(Date.now()/1000));
    assert.ok(expiration<=Math.floor(Date.now()/1000)+86400);
  }
  assert.equal(first!.headers['apns-push-type'],'alert');
  assert.equal(second!.headers['apns-push-type'],'background');
  assert.equal(first!.headers['apns-collapse-id'],second!.headers['apns-collapse-id']);
  const [h,p,sig]=String(first!.headers.authorization).replace(/^bearer /,'').split('.');
  assert.deepEqual(JSON.parse(Buffer.from(h!,'base64url').toString()),{alg:'ES256',kid:config.keyId});
  assert.equal(JSON.parse(Buffer.from(p!,'base64url').toString()).iss,config.teamId);
  assert(verify('sha256',Buffer.from(h+'.'+p),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(sig!,'base64url')));
  status=429;assert.equal(await push.send(token,alert,signal),'retry');
  status=410;assert.equal(await push.send(token,alert,signal),'unregistered');
  chmodSync(signingKeyPath,0o644);assert.throws(()=>createApns(config),/Private APNs signing key/);
});

test('push serialization rejects noncanonical occurrences and never copies extra fields into the operating system alert',()=>{
  const packet={version:1 as const,kind:'reminder' as const,key:randomUUID()+'/1'};
  for(const key of ['personal text',randomUUID()+'/0',randomUUID()+'/1/2',randomUUID()+'/01',randomUUID()+'/9007199254740992','AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA/1']){
    assert.throws(()=>apnsNotification({...packet,key}),/invalid_reminder_push/);
  }
  for(const extra of [{title:'private test text'},{deviceToken:'not-a-token'},{owner:randomUUID()},{toJSON:()=>({text:'hidden'})}]){
    assert.throws(()=>apnsNotification({...packet,...extra}),/invalid_reminder_push/);
  }
  const inherited=Object.assign(Object.create({toJSON(){return {text:'not a reminder'};}}),packet);
  const sent=apnsNotification(inherited);
  assert.deepEqual(JSON.parse(sent.body).lifestream,packet);
});
