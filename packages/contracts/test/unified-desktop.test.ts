import assert from 'node:assert/strict';
import {randomUUID, createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {
  admitUnifiedDesktopConsumer, unifiedDesktopConsumerPins, unifiedDesktopContractPin,
  unifiedDesktopSnapshot, validateUnifiedDesktopRecord, type UnifiedDesktopBoundary
} from '../src/unified-desktop-contracts.ts';
import {admitEffectiveSubject, admitEffectiveGrantAttribution, type EffectiveSubjectContext} from '../src/effective-subject.ts';
import {validateDesktopRequestAgainstSession,validateDesktopSessionRecord, type DesktopSession} from '../src/desktop-session.ts';
import {validateConversationHistoryRecord,admitHistoryEvent} from '../src/conversation-history.ts';
import {normalizeShellPreferenceDimensions} from '../src/shell-preferences.ts';
import {admitUnifiedDesktopProducer,unifiedDesktopConsumerPins as webPins} from '../../../apps/daily-web/owners/unified-desktop-contracts.js';

const now = '2026-12-23T01:00:00.000Z';
const stamp = '1.0.0';
const auth = {actorId:randomUUID(),authenticatedSessionId:randomUUID(),installationId:randomUUID()};
const ctx:EffectiveSubjectContext = {schemaVersion:stamp,...auth,effectiveUserId:randomUUID(),
  issuedAt:now,authorityRevision:8,generation:2};
const current = {context:ctx,sessionValid:true,actorEnabled:true,targetEnabled:true,
  systemAdministrator:true,authorityRevision:ctx.authorityRevision};
const session:DesktopSession = {
  schemaVersion:stamp,sessionId:randomUUID(),workspaceId:randomUUID(),resourceGroupId:randomUUID(),
  effectiveUserId:ctx.effectiveUserId,assistantId:randomUUID(),endpointRef:randomUUID(),
  sessionEpoch:2,ownershipRevision:3,controlEpoch:4,state:'observing',owner:null,
  surfaces:[{surfaceId:randomUUID(),kind:'browser',sourceBindingId:randomUUID(),sourceRevision:1,
    title:'Example',availability:'ready',reasonCode:null}],
  capabilities:['observeVideo','pointer','keyboard'],
  health:{container:'ready',display:'ready',source:'ready',bridge:'ready',guard:'ready',
    audio:'ready',saveStorage:'ready',stream:'ready',reasonCodes:[]},updatedAt:now
};
const takeover = {operation:'takeOver',schemaVersion:stamp,operationId:randomUUID(),idempotencyKey:randomUUID(),
  sessionId:session.sessionId,resourceGroupId:session.resourceGroupId,clientInstanceId:randomUUID(),
  expectedSessionEpoch:session.sessionEpoch,expectedOwnershipRevision:session.ownershipRevision,
  expectedControlEpoch:session.controlEpoch,payload:{surfaceId:session.surfaces[0]!.surfaceId}};
const list = {schemaVersion:stamp,operationId:randomUUID(),operation:'list',
  payload:{assistantId:session.assistantId,filter:'recent',pageSize:50,cursor:null}};
const examples: [UnifiedDesktopBoundary,string,object][] = [
  ['conversation-history','HistoryRequest',list],
  ['shell-preferences','ShellPreferencesRead',{schemaVersion:'1.1.0',operation:'read',endpointRef:session.endpointRef}],
  ['effective-subject','EffectiveSubjectRequest',{schemaVersion:stamp,operation:'endContext',operationId:randomUUID(),expectedGeneration:2,payload:{}}],
  ['desktop-session','OperationRequest',takeover]
];

for (const [name,record,vector] of examples) test(name+' producer, application and browser agree and reject changed authority or pins',()=>{
  const bytes=readFileSync(new URL('../src/schemas/'+name+'.schema.json',import.meta.url));
  const pin=unifiedDesktopContractPin(name);
  assert.equal(pin.digest,createHash('sha256').update(bytes).digest('hex'));
  assert.deepEqual(unifiedDesktopConsumerPins[name],pin);
  assert.deepEqual(webPins[name],pin);
  assert.ok(admitUnifiedDesktopProducer(name,pin));
  assert.ok(admitUnifiedDesktopConsumer(name,pin).valid);
  assert.ok(validateUnifiedDesktopRecord(name,record,vector,pin).valid);
  for (const change of [{schemaVersion:'99.0.0'},{actorId:ctx.actorId},{effectiveUserId:ctx.effectiveUserId},{extra:null}]) {
    assert.equal(validateUnifiedDesktopRecord(name,record,{...vector,...change},pin).valid,false);
  }
  for (const invalid of [null,{...pin,digest:'0'.repeat(64)},{...pin,extra:undefined},{...pin,schemaVersion:'9'},
    {...pin,[Symbol('extra')]:1},Object.defineProperty({...pin},'digest',{get:()=>assert.fail('getter invoked')})]) {
    assert.equal(admitUnifiedDesktopConsumer(name,invalid).valid,false);
    assert.equal(admitUnifiedDesktopProducer(name,invalid),false);
  }
});

test('contract snapshots do not coerce sparse arrays, non-JSON numbers or cyclic data',()=>{
  assert.equal(unifiedDesktopSnapshot([1, ,]),undefined);
  assert.equal(unifiedDesktopSnapshot({n:NaN}),undefined);
  const cyclic:unknown[]=[];cyclic.push(cyclic);
  assert.equal(unifiedDesktopSnapshot(cyclic),undefined);
  assert.equal(unifiedDesktopSnapshot({a:'test'},4),undefined);
});

test('history pages reject invalid identities, oversized requests and stale or missing event order',()=>{
  for(const change of [{assistantId:'not-an-id'},{cursor:''},{cursor:'x'.repeat(2049)},{pageSize:101},{pageSize:0}]) {
    assert.equal(validateConversationHistoryRecord('HistoryRequest',{...list,payload:{...list.payload,...change}}).valid,false);
  }
  assert.equal(admitHistoryEvent(3,2,4,4).valid,true);
  assert.equal(admitHistoryEvent(4,2,4,4).valid,false);
  assert.equal(admitHistoryEvent(3,2,3,4).valid,false);
});

test('presentation layout normalizes extreme dimensions without admitting control state',()=>{
  const v=normalizeShellPreferenceDimensions({theme:'system',textScale:NaN,motion:'reduced',contrast:'normal',
    keyboardHints:false,defaultView:'history',layout:{sidebarWidth:-20,activityWidth:5000,navigationExpanded:true,activityExpanded:false}});
  assert.deepEqual([v.textScale,v.layout.sidebarWidth,v.layout.activityWidth],[1,200,960]);
});

test('one current administrator can issue to a separate subject only with real actor authentication',()=>{
  const grant={principalId:ctx.effectiveUserId,issuedBy:auth.actorId,sessionId:auth.authenticatedSessionId,authenticationEvidenceRef:randomUUID()};
  const proof={principalId:auth.actorId,sessionId:auth.authenticatedSessionId,authenticationEvidenceRef:grant.authenticationEvidenceRef};
  assert.ok(admitEffectiveGrantAttribution(grant,proof,ctx,auth,current).valid);
  for(const change of [{issuer:randomUUID()},{principalId:auth.actorId},{issuedBy:ctx.effectiveUserId},{sessionId:randomUUID()}]){
    if ('issuer' in change) {
      assert.equal(admitEffectiveGrantAttribution(grant,{...proof,principalId:change.issuer},ctx,auth,current).valid,false);
    } else assert.equal(admitEffectiveGrantAttribution({...grant,...change},proof,ctx,auth,current).valid,false);
  }
  for(const change of [{authorityRevision:9},{targetEnabled:false},{actorEnabled:false},{sessionValid:false},{systemAdministrator:false}]){
    assert.equal(admitEffectiveGrantAttribution(grant,proof,ctx,auth,{...current,...change}).valid,false);
  }
  for(const change of [{generation:1},{actorId:ctx.effectiveUserId},{installationId:randomUUID()},{authenticatedSessionId:randomUUID()}]){
    assert.equal(admitEffectiveSubject({...ctx,...change},auth,current).valid,false);
  }
  const self={...ctx,effectiveUserId:ctx.actorId};
  assert.ok(admitEffectiveGrantAttribution({...grant,principalId:self.actorId},proof,self,auth,
    {...current,context:self,systemAdministrator:false}).valid);
});

test('desktop metadata is bound to the exact client, source, group, epochs and ownership revision',()=>{
  const valid=validateDesktopSessionRecord('DesktopSession',session);
  assert.ok(valid.valid,JSON.stringify(valid.errors));
  const check=(patch:object)=>validateDesktopRequestAgainstSession({...takeover,...patch},session,takeover.clientInstanceId,Date.parse(now));
  assert.ok(check({}).valid);
  for(const change of [{clientInstanceId:randomUUID()},{resourceGroupId:randomUUID()},{expectedSessionEpoch:1},
    {expectedOwnershipRevision:1},{expectedControlEpoch:0},{payload:{surfaceId:randomUUID()}}])assert.equal(check(change).valid,false);
  assert.equal(validateDesktopSessionRecord('DesktopSession',{...session,surfaces:[...session.surfaces,...session.surfaces]}).valid,false);
});
