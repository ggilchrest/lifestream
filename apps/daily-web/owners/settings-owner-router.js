import {settingsRoutes,settingsControlFamilies} from '/daily/owners/settings-routes.js';
import {admitUnifiedDesktopProducer} from '/daily/owners/unified-desktop-contracts.js';

const placements={conversation:['conversation','session'],profile:['assistants','assistant'],voice:['assistants','assistant'],person:['preferences','self'],relationship:['assistants','assistant'],intake:['library','relationship'],records:['library','relationship'],settings:['assistants','relationship'],initiative:['assistants','relationship'],discovery:['library','relationship'],insights:['library','relationship'],lab:['administration','relationship'],readiness:['administration','relationship'],privacy:['preferences','relationship'],session:['preferences','account'],account:['preferences','account'],memory:['library','assistant'],adaptations:['assistants','assistant'],capabilities:['library','capabilities'],people:['administration','authority'],skills:['administration','skills'],proposals:['library','proposals']};
export const settingsSections=Object.freeze([{id:'preferences',label:'Settings'},{id:'assistants',label:'Assistants'},{id:'library',label:'Library'},{id:'administration',label:'Administration'}].map(Object.freeze));
export const settingsOwnerPanels=Object.freeze(settingsRoutes.map(route=>Object.freeze({...route,section:placements[route.id][0],scope:placements[route.id][1],panelId:route.id,legacyDestination:route.id,advanced:['lab','readiness'].includes(route.id)})));
// Splits refer to existing live nodes. They are never a second settings owner.
export const settingsFamilyPresentation=Object.freeze(settingsControlFamilies.map(family=>Object.freeze({familyId:family.id,inventoryRow:family.inventoryRow,legacyDestination:family.destination,section:family.inventoryRow===9||family.inventoryRow===14||family.inventoryRow===15||family.inventoryRow===19||family.inventoryRow===31?'administration':family.inventoryRow===11||family.inventoryRow===12?'assistants':family.inventoryRow===23||family.inventoryRow===26?'assistants':family.inventoryRow===27||family.inventoryRow===28?'preferences':placements[family.destination][0],advanced:[9,14,15,19,31].includes(family.inventoryRow),temporary:[17,20,24,25].includes(family.inventoryRow)})));
export function resolveSettingsOwnerRoute(destination){
 const id=typeof destination==='string'?destination.replace(/^(?:\/control\/|\.\/)?security\.html#/,'').replace(/^#/,''):null;
 return settingsOwnerPanels.find(panel=>panel.legacyDestination===id)??settingsRegionPanels.find(panel=>panel.panelId===id)??null;
}
export function ownerScopeAvailable(panel,availability){return !!panel&&availability?.[panel.scope]===true;}

export function settingsScopeIdentity(scope){
 const context=scope?.userContext?.context??scope?.context;
 return JSON.stringify([scope?.principalId??context?.actorId,scope?.sessionId??context?.authenticatedSessionId,context?.effectiveUserId??scope?.effectiveUserId,context?.generation??scope?.contextGeneration,context?.authorityRevision,scope?.assistantId,scope?.relationshipId,scope?.endpointRef]);
}

export function readSettingsOwnerScope(win,ownerContext){
 const auth=win.lifestreamAuth,session=auth?.session,envelope=win.lifestreamUserContext?.read?.(),projection=win.lifestreamShellScope?.read?.()?.scope;
 if(auth?.mode==='local-password'&&!session)return null;
 if(win.lifestreamUserContext&&!envelope)return null;
 if(envelope){const c=envelope.context;if(!admitUnifiedDesktopProducer('effective-subject',envelope.producerPin)||!c||c.actorId!==session?.principalId||c.authenticatedSessionId!==session?.sessionId||envelope.actor?.principalId!==c.actorId||envelope.effectiveUser?.principalId!==c.effectiveUserId||c.actorId!==c.effectiveUserId&&envelope.actor?.systemAdministrator!==true||!Number.isSafeInteger(c.generation)||!Number.isSafeInteger(c.authorityRevision)||typeof envelope.contextRef!=='string')return null;
  return {actorId:c.actorId,effectiveUserId:c.effectiveUserId,generation:c.generation,authorityRevision:c.authorityRevision,contextRef:envelope.contextRef,sessionId:c.authenticatedSessionId,envelope,key:JSON.stringify([c.actorId,c.effectiveUserId,c.authenticatedSessionId,c.generation,c.authorityRevision,envelope.contextRef,ownerContext?.assistantId,ownerContext?.relationship?.relationshipId])};
 }
 if(projection?.effectiveUserId&&projection.effectiveUserId!==session?.principalId)return null;
 return {actorId:session?.principalId,effectiveUserId:session?.principalId,sessionId:session?.sessionId,key:JSON.stringify([auth?.mode,session?.principalId,session?.sessionId,ownerContext?.assistantId,ownerContext?.relationship?.relationshipId])};
}

const regions=[
 ['reply-inspection','Advanced reply inspection','administration','relationship','settings',[9],['[data-settings-owner-region="reply-inspection"]'],true],
 ['discovery-policy','Discovery policy','assistants','relationship','discovery',[11],['[data-settings-owner-region="discovery-policy"]']],
 ['learning','Learning and attention preferences','assistants','relationship','discovery',[12],['[data-settings-owner-region="learning"]']],
 ['memory-policy','Automatic and visual memory policy','assistants','relationship','conversation',[23],['[data-settings-owner-region="memory-policy"]']],
 ['notifications','Notifications','preferences','session','conversation',[27],['[data-settings-owner-region="notifications"]']],
 ['connections','Connections and channels','preferences','session','conversation',[28],['.room-away','[data-settings-owner-region="subscriptions"]','[data-settings-owner-region="my-connections"]']],
 ['appearance','Appearance','assistants','session','conversation',[26],['.presentation-panel']],
 ['session-definition','Advanced session definition','administration','session','session',[19],['#session-definition-panel'],true],
 ['handoff','Continue on another device','conversation','session','session',[20],['#session-handoff-panel']],
 ['device-settings','Effective device settings','preferences','session','session',[18],['#endpoint-configuration-panel']],
 ['discovery-content','Discoveries','library','relationship','discovery',[],['[data-settings-owner-region="discovery-content"]','[data-settings-owner-region="experience-records"]']],
 ['outcomes','Outcomes and diagnostics','administration','relationship','discovery',[31],['[data-settings-owner-region="outcomes"]','.room-incidents','[data-settings-owner-region="memory-jobs"]','[data-settings-owner-region="experience-lineage"]'],true]
];
export const settingsRegionPanels=Object.freeze(regions.map(([panelId,label,section,scope,legacyDestination,inventoryRows,selectors,advanced=false])=>Object.freeze({panelId,id:panelId,label,section,scope,legacyDestination,inventoryRows:Object.freeze(inventoryRows),selectors:Object.freeze(selectors),advanced,external:false})));
export function resolveSettingsFamilyRoute(familyId){const family=settingsControlFamilies.find(item=>item.id===familyId);if(!family)return null;return settingsRegionPanels.find(panel=>panel.inventoryRows.includes(family.inventoryRow))??resolveSettingsOwnerRoute(family.destination);}

// Register original DOM subtrees before their presentation owner moves them.
// Queries continue to find dynamically replaced descendants in those subtrees.
export function createSettingsOwnerRegions(root,definitions){
 const regions={};for(const [id,selectors]of Object.entries(definitions)){const region=root.ownerDocument?.createElement('section')??document.createElement('section');region.dataset.settingsOwnerRegion=id;const nodes=selectors.flatMap(selector=>typeof selector==='string'?[...root.querySelectorAll(selector)]:[selector]).filter(Boolean);for(const node of new Set(nodes))region.append(node);root.append(region);regions[id]=region;}
 const roots=()=>[root,...Object.values(regions)];
 return {regions,query(selector){for(const node of roots()){if(node!==root&&node.matches(selector))return node;const result=node.querySelector(selector);if(result)return result;}return null;},queryAll(selector){return [...new Set(roots().flatMap(node=>[...(node!==root&&node.matches(selector)?[node]:[]),...node.querySelectorAll(selector)]))];}};
}
