import {assistantCoreArguments} from '../scripts/assistant-core-build.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';import {spawn,spawnSync} from 'node:child_process';import {readFile,mkdtemp,rm,copyFile,writeFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {fileURLToPath} from 'node:url';
test('native policy refresh fences account and endpoint currentness',{timeout:60000},async t=>{
 if(process.platform!=='darwin'){t.skip('macOS Foundation required');return}
 const dir=await mkdtemp(join(tmpdir(),'native-health-policy-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const fixture=process.env.MOBILE_JOINED_FIXTURE;
 const seedPath=join(fixture??dir,'seed.json');
 if(!fixture){
  const {matchedMobileServer}=await import('./fixtures/matched-mobile-server.mjs');
  const {approve,consentRequest,prepared}=await import('../../server/test/health-production-fixture.ts');
  const {mobileContextPin}=await import('../../../packages/contracts/src/mobile-context.ts');
  const producer=await matchedMobileServer(t);
  await producer.ask({command:'open',case:'current-policy'});
  const host=producer.host,e=await prepared(host);
  for(const purpose of ['collection','transmission'])await approve(host,consentRequest(host,e,purpose));
  const answer=await host.request('/api/runtime/v1/mobile-context',{producerPin:mobileContextPin,operation:'policy',payload:{enrollmentId:e.enrollmentId}});
  assert.equal(answer.status,200);
  await writeFile(seedPath,JSON.stringify({principalId:host.owner.principalId,endpointId:host.endpointId,enrollmentId:e.enrollmentId,policyResponse:answer.json()}),{mode:0o600});
  await producer.close();
 }
 const seed=JSON.parse(await readFile(seedPath,'utf8')),ios=fileURLToPath(new URL('../',import.meta.url)),native=n=>join(ios,'ios/App/CapApp-SPM/Sources/CapApp-SPM',n);await copyFile(new URL('./native-health-policy-probe.swift',import.meta.url),join(dir,'main.swift'));
 {const args=['-D','DEBUG',...assistantCoreArguments(),native('NativeTransport.swift'),native('ConnectionStore.swift'),native('NativeHealthPolicy.swift'),join(dir,'main.swift'),'-o',join(dir,'probe')];let r=spawnSync('swiftc',args,{encoding:'utf8'});assert.equal(r.status,0,r.stderr)}
 let mode='allowed',contexts=0,policyCalls=0;const server=createServer(async(req,res)=>{res.setHeader('content-type','application/json');if(req.url==='/api/auth/v1/session'){res.end(JSON.stringify({csrfToken:'synthetic-csrf'}));return}if(req.url==='/api/auth/v1/user-context'){res.end(JSON.stringify({contextRef:'synthetic-context',context:{actorId:seed.principalId,effectiveUserId:mode==='nonself'?'00000000-0000-4000-8000-000000000099':seed.principalId,authenticatedSessionId:'00000000-0000-4000-8000-000000000003'}}));return}if(req.url==='/api/runtime/v1/session-context'){contexts++;res.end(JSON.stringify({revision:mode==='changed'&&contexts>1?2:1,endpoint:{endpointId:seed.endpointId}}));return}if(req.url==='/api/runtime/v1/mobile-context'){policyCalls++;assert.equal(req.headers['x-lifestream-csrf'],'synthetic-csrf');assert.equal(req.headers['x-lifestream-user-context'],'synthetic-context');let bytes='';for await(const chunk of req)bytes+=chunk;const input=JSON.parse(bytes);assert.equal(input.operation,'policy');assert.equal(input.payload.enrollmentId,seed.enrollmentId);res.end(JSON.stringify(seed.policyResponse));return}res.writeHead(404);res.end()});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true})});
 for(mode of ['allowed','changed','nonself']){contexts=0;const prior=policyCalls,result=await new Promise((resolve,reject)=>{let p=spawn(join(dir,'probe'),[seedPath,mode]),out='',err='';p.stdout.on('data',x=>out+=x);p.stderr.on('data',x=>err+=x);p.on('error',reject);p.on('close',code=>resolve({code,out,err}));p.stdin.end('http://127.0.0.1:'+server.address().port+'\n')});assert.equal(result.code,0,mode+': '+result.err);assert.match(result.out,mode==='allowed'?/typed current policy admitted/:/stale or nonself policy denied/);assert.equal(policyCalls-prior,mode==='nonself'?0:1)}
});
