import {randomUUID as id} from 'node:crypto';
import {unifiedDesktopContractPin} from '@lifestream/contracts/unified-desktop-contracts';
import {workspaceRecord,type HostSnapshot,type HostAuthority,type WorkspaceBinding,type HostFence,type HostInput} from '@lifestream/contracts/desktop-workspace';
import type {DesktopHost} from '../../src/runtime/desktop-host.ts';

export const binding=(user=id(),assistantId=id(),installationId=id()):WorkspaceBinding=>({
 schemaVersion:'1.0.0',installationId,effectiveUserId:user,assistantId,workspaceId:id(),endpointRef:id(),resourceGroupId:id(),
 surfaces:[{kind:'browser',surfaceId:id(),sourceBindingId:id(),audio:false,view:true,control:true,assistant:true},
  {kind:'desktop',surfaceId:id(),sourceBindingId:id(),audio:true,view:true,control:true,assistant:true}],transferPolicy:'disabled'
});

export function mockDesktop(b=binding(),now:()=>number=Date.now){
 const status:HostSnapshot={schemaVersion:'1.0.0',resourceGroupId:b.resourceGroupId,processInstanceId:id(),runId:id(),
  sessionEpoch:1,controlEpoch:0,ownershipRevision:0,observedAt:new Date(now()).toISOString(),leaseId:null,
  lastTransitionId:null,neutral:true,recoveryRequired:false,
  health:{container:'ready',display:'ready',source:'ready',guard:'ready',stream:'ready',audio:'ready',bridge:'ready',saveStorage:'ready',reasonCodes:[]},
  surfaces:b.surfaces.map(({surfaceId,sourceBindingId,kind})=>({kind,surfaceId,sourceBindingId,sourceRevision:1,
    width:1024,height:720,ready:true,isolated:true,audioReady:true,streamReady:true,adapterReady:true,reasonCode:null}))};
 const tab=id();
 const counters={fences:0,grants:0,renewals:0,actions:0,inputs:0,observations:0};
 const listeners=new Set<()=>void>();
 const controls:{beforeFence?:(f:HostFence)=>Promise<void>;afterGrant?:(a:HostAuthority)=>Promise<void>;onInput?:(v:HostInput)=>Promise<void>;
  badRelease:boolean;admissions:HostAuthority[]}={badRelease:false,admissions:[]};
 const read=()=>structuredClone({...status,observedAt:new Date(now()).toISOString()});
 const host:DesktopHost={binding:b,protocol:unifiedDesktopContractPin('desktop-workspace'),active:true,
  status:async()=>read(),
  async fence(f){
   if(!workspaceRecord('HostFence',f)||f.controlEpoch<=status.controlEpoch)throw Error('unfenced');
   status.leaseId=null;status.controlEpoch=f.controlEpoch;status.ownershipRevision=f.ownershipRevision;
   status.lastTransitionId=f.transitionId;
   counters.fences++;
   await controls.beforeFence?.(f);
   status.neutral=!controls.badRelease;status.recoveryRequired=controls.badRelease;
   return read();
  },
  async grant(value,transitionId,task){
   if(!workspaceRecord('HostAuthority',value)||status.leaseId||value.controlEpoch!==status.controlEpoch||
     status.lastTransitionId!==transitionId||value.ownershipRevision!==status.ownershipRevision+1||!status.neutral)
    throw Error('invalid lease');
   counters.grants++;controls.admissions.push(value);
   status.leaseId=value.leaseId;status.ownershipRevision=value.ownershipRevision;
   await controls.afterGrant?.(value);
   return {snapshot:read(),observation:task?{revision:++counters.observations,application:'browser',width:1024,height:720,
    capturedAt:new Date(now()).toISOString(),notice:null,trust:'untrustedPageData',page:{text:'Synthetic',url:'about:blank',title:'Prototype',
     tabId:tab,scroll:[0,0],viewport:[1024,720],targets:[]},tabs:[{tabId:tab,selected:true,url:'about:blank'}]}:null};
  },
  async renew(value){
   if(value.leaseId!==status.leaseId||!workspaceRecord('HostRenewal',value))throw Error('renewal denied');
   counters.renewals++;return read();
  },
  async input(value){
   if(value.leaseId!==status.leaseId||!workspaceRecord('HostInput',value))throw Error('not current');
   await controls.onInput?.(value);counters.inputs++;status.neutral=!['keyDown','down'].includes(value.input.kind);
  },
  async execute(value){
   if(value.leaseId!==status.leaseId||!workspaceRecord('TaskExecution',value))throw Error('not current');
   counters.actions++;
   return {observation:{revision:++counters.observations}};
  },
  async outcome(){return null;},
  async asset(){return Buffer.from('/* fixture */');},
  async media(){throw Error('no physical screen in this fixture');},
  subscribe(fn){listeners.add(fn);return ()=>{listeners.delete(fn);};}
 };
 return {host,status,counters,controls,end:()=>{for(const fn of listeners)fn();}};
}
