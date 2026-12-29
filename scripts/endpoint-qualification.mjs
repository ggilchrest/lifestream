import assert from 'node:assert/strict';
import {PwceGatewayClient,readDeviceTopology} from '../packages/providers-pwce/dist/index.js';
import {createRoomQualification} from './room-qualification-host.mjs';

// The deployment owns activation. The consumer returns only the scoped
// current list of physical resources and the local logical identity.
export async function openEndpointQualification({user,producer}){
 const room=await createRoomQualification({user});
 try{
  const {owner}=room.source;
  const topology=async({signal}={})=>{
   if(!producer)throw Error('A separate inventory provider was not selected');
   const {baseUrl,token,worldRef,siteRef,externalEntityId,sourceRef,maxAgeMs}=producer;
   assert.match(baseUrl,/^http:\/\/127\.0\.0\.1:\d+$/);
   const client=new PwceGatewayClient({baseUrl,token});
   const identity={participantRefs:[owner.principalId],endpointRef:owner.endpointId,
     assistantRef:owner.assistantId,audienceRef:'private.fixture'};
   return readDeviceTopology(client,{worldRef,siteRef,externalEntityId,sourceRef,maxAgeMs},identity,
    ()=>!signal?.aborted,signal??AbortSignal.timeout(7000));
  };
  return {owner,speak:room.source.speak,chat:room.source.chat,close:room.close,topology};
 }catch(error){await room.close();throw error;}
}
