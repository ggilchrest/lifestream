import {assistantCoreArguments} from '../scripts/assistant-core-build.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,rm,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';

test('a delayed synthetic heartbeat causes the exact fail-closed audience outage', {timeout:30000},async t=>{
 if(process.platform!=='darwin'){t.skip('Foundation host probe requires macOS');return;}
 const root=await mkdtemp(join(tmpdir(),'audience-delay-'));
 const requests=[],errors=[];
 let releaseSent=false;
 async function handle(req,res){
  let raw='';
  for await(const chunk of req)raw+=chunk;
  res.setHeader('content-type','application/json');
  if(req.method==='GET')return res.end(JSON.stringify({revision:0,privateAllowed:false,classification:'unknown'}));
  const input=JSON.parse(raw);
  requests.push(input);
  if(input.operation==='renew')await new Promise(r=>setTimeout(r,2200));
  if(input.operation==='end'){
   // Exercise the asynchronous release. An exiting client must not leave the
   // test server reading a partial request or silently discard this exchange.
   await new Promise(r=>setTimeout(r,100));
   res.once('finish',()=>{releaseSent=true;});
  }
  const until=new Date(Date.now()+19000).toISOString();
  res.end(JSON.stringify({revision:1,leaseId:input.leaseId,privateAllowed:true,classification:'solo-supported',expiresAt:until,leaseExpiresAt:until}));
 }
 const server=createServer((req,res)=>{handle(req,res).catch(error=>{errors.push(error.code||error.name);res.destroy();});});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{
  server.closeAllConnections();
  await new Promise(r=>server.close(r));
  await rm(root,{recursive:true,force:true});
 });
 const ios=fileURLToPath(new URL('../',import.meta.url));
 const native=n=>join(ios,'ios/App/CapApp-SPM/Sources/CapApp-SPM',n);
 await copyFile(new URL('./native-audience-timeout-probe.swift',import.meta.url),join(root,'main.swift'));
 const args=['-D','DEBUG',...assistantCoreArguments(),native('NativeTransport.swift'),native('ConnectionStore.swift'),native('NativeAudience.swift'),join(root,'main.swift'),'-o',join(root,'probe')];
 const result=spawnSync('swiftc',args,{encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
 const p=spawn(join(root,'probe'),[],{stdio:['pipe','pipe','pipe']});
 let out='',err='';
 p.stdout.on('data',x=>out+=x);
 p.stderr.on('data',x=>err+=x);
 p.stdin.end('http://127.0.0.1:'+server.address().port+'\n');
 const [code]=await once(p,'close');
 assert.equal(code,0,err||'native probe failed');
 const value=JSON.parse(out);
 assert.equal(value.ok,true);
 assert.equal(value.ended,true);
 assert.deepEqual(value.diagnostics,['audience_renew_failure:request_timed_out']);
 assert.equal(value.failure,"The private server could not verify this app's live audience session. Reconnect and try again.");
 assert.deepEqual(errors,[]);
 assert.deepEqual(requests.map(v=>v.operation),['begin','renew','end']);
 assert.ok(requests[0].leaseId);
 assert.ok(requests.every(v=>v.leaseId===requests[0].leaseId));
 assert.equal(releaseSent,true,'the native probe exited before the release was answered');
});
