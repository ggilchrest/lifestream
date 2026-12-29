import assert from 'node:assert/strict';
import {randomUUID as id} from 'node:crypto';
import {test} from 'node:test';
import {workspaceRecord,type DesktopWorkspaceRecords} from '../src/desktop-workspace.ts';
import {unifiedDesktopConsumerPins} from '../src/unified-desktop-contracts.ts';
import {admitUnifiedDesktopProducer} from '../../../apps/daily-web/owners/unified-desktop-contracts.js';

const version={schemaVersion:'1.0.0' as const},binding={...version,installationId:id(),effectiveUserId:id(),assistantId:id(),workspaceId:id(),
 resourceGroupId:id(),endpointRef:id(),surfaces:[{surfaceId:id(),sourceBindingId:id(),kind:'browser' as const,view:true,control:true,audio:false,assistant:true}],
 transferPolicy:'disabled' as const};
const run={...version,resourceGroupId:binding.resourceGroupId,processInstanceId:id(),runId:id(),sessionEpoch:3,ownershipRevision:1,controlEpoch:2};
const source={surfaceId:binding.surfaces[0]!.surfaceId,sourceBindingId:binding.surfaces[0]!.sourceBindingId,sourceRevision:1};
const frame={width:1024,height:720},viewerId=id(),base='/api/runtime/v1/desktop-viewers/'+viewerId;
const instant='2026-12-23T03:30:00.000Z';
const ticket={...run,...source,leaseId:id()},renew={...ticket,sequence:1};
const intent={...version,taskId:id(),operationId:id(),expectedRevision:3};
const set:DesktopWorkspaceRecords={
 WorkspaceBinding:binding,
 HostSnapshot:{...run,health:{container:'ready',display:'ready',source:'ready',guard:'ready',bridge:'ready',audio:'unavailable',
  stream:'ready',saveStorage:'ready',reasonCodes:['audioUnavailable']},surfaces:[{...source,...frame,kind:'browser',ready:true,
  isolated:true,adapterReady:true,streamReady:true,audioReady:false,reasonCode:null}],neutral:true,leaseId:null,
  lastTransitionId:null,recoveryRequired:false,observedAt:instant},
 HostFence:{...run,transitionId:id()},
 HostAuthority:{...ticket,actorId:id(),authenticatedSessionId:id(),contextRef:id(),authorityRevision:1,generation:0,
  conversationId:id(),sessionId:id(),kind:'human',clientInstanceId:id(),taskId:null},
 HostRenewal:renew,HostInput:{...renew,...frame,input:{kind:'down',x:45,y:120,button:1}},
 TaskAdmission:{...version,taskId:intent.taskId,surfaceId:source.surfaceId,conversationId:id(),allowedOrigins:['http://127.0.0.1:8076'],
  operations:['observe','navigate','fill','activate'],maxSteps:16,expiresAt:instant},
 TaskAction:{...intent,action:{operation:'activate',targetId:id()}},
 TaskApproval:{...intent,effectId:id(),humanConfirmed:true},
 TaskExecution:{...renew,step:{...intent,action:{operation:'activate',targetId:id()}},approval:{...intent,effectId:id(),humanConfirmed:true}},
 SessionDirectory:{...version,sessions:[],positions:[]},
 EventPage:{...version,sessionId:id(),events:[],after:2,sequence:2,gap:false},
 ViewerConnection:{...version,viewerId,connectPath:base+'/stream',clientPath:base+'/client/',expiresAt:instant,...source,...frame,sessionEpoch:1},
 ClientIdentity:{...version,clientInstanceId:id()}
};
const pin=unifiedDesktopConsumerPins['desktop-workspace'];
test('the optional desktop host companion admits exact records and rejects every unknown field and pin',()=>{
 assert.ok(admitUnifiedDesktopProducer('desktop-workspace',pin));
 const wrong={...pin,digest:'0'.repeat(64)};
 assert.ok(!admitUnifiedDesktopProducer('desktop-workspace',wrong));
 for(const [key,row] of Object.entries(set)){
  const kind=key as keyof DesktopWorkspaceRecords;
  assert.ok(workspaceRecord(kind,row,pin),kind);
  assert.ok(!workspaceRecord(kind,row,wrong),key);
  for(const value of [{...row,transfer:true},{...row,schemaVersion:'1.0.1'},{...row,schemaVersion:null}])
   assert.ok(!workspaceRecord(kind,value,pin),key);
 }
});
test('ambiguous scopes, noncanonical origins, stale approvals and source substitution fail closed',()=>{
 const b=binding.surfaces[0]!;
 for(const surfaces of [[b,b],[b,{...b,kind:'desktop'}],[{...b,view:false}],[{...b,audio:true,view:false,control:false}]]){
  assert.ok(!workspaceRecord('WorkspaceBinding',{...binding,surfaces}));
 }
 assert.ok(!workspaceRecord('HostAuthority',{...set.HostAuthority,taskId:id()}));
 assert.ok(!workspaceRecord('HostSnapshot',{...set.HostSnapshot,surfaces:[{...set.HostSnapshot.surfaces[0],isolated:false}]}));
 assert.ok(!workspaceRecord('HostInput',{...set.HostInput,input:{kind:'move',x:1024,y:16}}));
 assert.ok(!workspaceRecord('ViewerConnection',{...set.ViewerConnection,viewerId:id()}));
 assert.ok(!workspaceRecord('SessionDirectory',{...set.SessionDirectory,positions:[{sessionId:id(),sessionEpoch:1,conversationId:id(),eventSequence:1}]}));
 assert.ok(!workspaceRecord('EventPage',{...set.EventPage,sequence:3}));
 assert.ok(workspaceRecord('EventPage',{...set.EventPage,sequence:3,gap:true}));
 assert.ok(!workspaceRecord('TaskExecution',{...set.TaskExecution,approval:{...set.TaskApproval,operationId:id()}}));
 for(const first of ['http://site.invalid/a','*','http://user@site.invalid','file:///tmp','http://site.invalid:80']){
  assert.ok(!workspaceRecord('TaskAdmission',{...set.TaskAdmission,allowedOrigins:[first]}));
 }
 for(const action of [{operation:'save',file:'../other.txt'},{operation:'type',text:'x'.repeat(20000)},
    {operation:'launch',application:'console'},{operation:'back',targetId:id()},{operation:'paste'}]){
  assert.ok(!workspaceRecord('TaskAction',{...intent,action}));
 }
});
