const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const positive=value=>Number.isSafeInteger(value)&&value>0;
// This is an in-page navigation projection of the existing targeted read, not
// a conversation selection, a relationship creation or a privacy grant.
export function projectDailyAssistantContext(value,targetId,effectiveUserId){
 const assistant=value?.assistant,profiles=assistant?.profiles,relationships=value?.relationships;
 if(!uuid(targetId)||!uuid(effectiveUserId)||assistant?.assistantId!==targetId||!Array.isArray(profiles)||profiles.length>128||!Array.isArray(relationships)||relationships.length>128)throw Error('The current Assistant context is unavailable.');
 const active=profiles.filter(profile=>profile?.status==='active');
 if(active.length!==1||active[0].assistantId!==targetId||!uuid(active[0].profileId)||!positive(active[0].revision))throw Error('The active Assistant is unavailable.');
 const ids=new Set();
 for(const relationship of relationships){
  if(!relationship||Object.keys(relationship).sort().join(',')!=='assistantId,relationshipId,revision,status,userId'||relationship.assistantId!==targetId||relationship.userId!==effectiveUserId||!uuid(relationship.relationshipId)||ids.has(relationship.relationshipId)||!positive(relationship.revision)||typeof relationship.status!=='string'||relationship.status.length>24)throw Error('The current relationship is unavailable.');
  ids.add(relationship.relationshipId);
 }
 const owned=relationships.filter(relationship=>relationship.status==='active');
 if(owned.length>1)throw Error('The current relationship is ambiguous.');
 return {assistant,relationship:owned[0]??null};
}

// Match the semantic owner published by App. A fresh equal read is not a new
// owner: clearing Room here would receive no changed-owner publication.
export function sameDailyAssistantContext(assistant,relationship,next){
 const key=(a,r)=>{const active=a?.profiles?.filter(profile=>profile?.status==='active');if(!a||active?.length!==1)return null;const p=active[0];return JSON.stringify([a.assistantId,p.profileId,p.revision,r?.relationshipId??null,r?.revision??null,r?.status??null]);};
 const before=key(assistant,relationship);return before!==null&&before===key(next?.assistant,next?.relationship)&&(relationship?.userId??null)===(next?.relationship?.userId??null);
}
