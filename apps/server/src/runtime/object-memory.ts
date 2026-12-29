import type {Database,MemoryRecord,MemoryRepository} from '@lifestream/storage-sqlite';
import type {ObjectStatus} from '@lifestream/providers-pwce';
import {AuthenticationError} from '../auth/local-auth.ts';
import {ObjectApprovals,assertObjectOwner,digest,memoryScope,type ObjectOwner,type ObjectAssociation} from './object-approval.ts';

const terms=(value:string)=>value.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)??[];
const excluded=new Set(['where','what','which','is','are','was','were','did','do','i','my','the','a','an','it','please','in','on',
 'to','at','of','from','and','find','locate','that','last','see','seen','me','you','remember']);
const meaningful=(value:string)=>new Set(terms(value).filter(w=>!excluded.has(w)));
const foreign=(ref:unknown):ref is string=>typeof ref==='string'&&/^pwce:item:[0-9a-f-]{36}$/.test(ref);
const conflict=()=>new AuthenticationError(409,'object_association_changed');
const key=(owner:ObjectOwner,ref:string)=>digest([memoryScope(owner),owner.worldRef,owner.siteRef,owner.profileRef,ref]);

// Store relational meaning as one normal owner memory. The action journal
// holds only an idempotency reference while a permitted write is pending.
export class ObjectMemory {
 private readonly db:Database;
 private readonly memories:MemoryRepository;
 private readonly journal:ObjectApprovals;
 constructor(db:Database,memories:MemoryRepository,journal:ObjectApprovals){
  this.db=db;this.memories=memories;this.journal=journal;
 }
 associate(owner:ObjectOwner,result:ObjectStatus,meaning?:string):ObjectAssociation{
  const row=this.journal.read(owner,result.actionRef);
  if(row.approvalRef!==result.approvalRef||row.requestDigest!==result.requestDigest||
     row.capability!==result.capability)throw conflict();
  if(row.association!=='pending')return row.association;
  if(row.state!=='completed'||!row.memoryId||result.state!=='completed'||
    result.output?.capability!=='world.enrollItem')throw conflict();
  if(!meaning)return 'pending';
  const {item}=result.output.result;
  if(!foreign(item.itemRef)||item.siteRef!==owner.siteRef||row.meaningDigest!==digest([row.actionRef,meaning]))throw conflict();
  if(this.journal.policy(owner)!==row.policyRevision||!owner.allowed(meaning,row.memoryId))
   return this.journal.link(owner,row,'withheld',null);
  const automaticMemoryKey=key(owner,item.itemRef);
  const record:MemoryRecord={id:row.memoryId,assistantId:owner.assistantId,content:meaning,
   provenance:{actor:owner.principalId,actorId:owner.principalId,effectiveUserId:owner.principalId,
    source:'reviewed-object-meaning',epistemicStatus:'userStatement',relationshipId:owner.relationshipId,
    objectRef:item.itemRef,objectRevision:item.revision,worldRef:owner.worldRef,siteRef:owner.siteRef,profileRef:owner.profileRef,
    automaticMemoryKey},lifecycle:{status:'candidate',revision:1},createdAt:new Date().toISOString()};
  assertObjectOwner(owner);
  try{
   const [id]=this.memories.admitAutomatic([record],owner.principalId,false,()=>{
    const current=this.db.readGet(`SELECT 1 AS ok FROM object_action_receipts a JOIN automatic_memory_policies m
     ON m.scope_key=a.memory_key AND m.revision=a.policy_revision AND m.enabled=1
     WHERE a.action_ref=? AND a.memory_id=? AND a.revision=? AND a.association='pending'
       AND m.principal_id=? AND m.assistant_id=? AND m.relationship_id=?`,
     row.actionRef,row.memoryId,row.revision,owner.principalId,owner.assistantId,owner.relationshipId);
    return current?.ok===1;
   });
   assertObjectOwner(owner);
   if(!id||id==='excluded')return this.journal.link(owner,row,'withheld',null);
   const stored=this.memories.get(owner.assistantId,id);
   if(stored?.provenance.automaticMemoryKey!==automaticMemoryKey||stored.provenance.actor!==owner.principalId||
      stored.provenance.objectRef!==item.itemRef||stored.content!==meaning||stored.lifecycle.status!=='active'||
      !owner.allowed(meaning,id))return this.journal.link(owner,row,'withheld',null);
   return this.journal.link(owner,row,'saved',id);
  }catch(error){
   if(error instanceof AuthenticationError)throw error;
   return this.journal.read(owner,row.actionRef).association;
  }
 }
 resolve(owner:ObjectOwner,phrase:string){
  const revision=this.journal.policy(owner);
  const matches:{itemRef:string;siteRef:string;description:string;memoryId:string}[]=[];
  const wanted=meaningful(phrase);
  if(!revision||!wanted.size)return matches;
  const entries=this.db.readAll<{id:string}>(`SELECT m.id FROM memories m
    WHERE m.assistant_id=? AND json_extract(m.provenance_json,'$.actor')=?
     AND json_extract(m.provenance_json,'$.relationshipId')=? AND json_extract(m.lifecycle_json,'$.status')='active'
     AND json_extract(m.provenance_json,'$.source')='reviewed-object-meaning'
     AND EXISTS(SELECT 1 FROM object_action_receipts a WHERE a.memory_id=m.id AND a.association='saved')
    ORDER BY m.id LIMIT 241`,owner.assistantId,owner.principalId,owner.relationshipId);
  if(entries.length>240)throw new AuthenticationError(409,'object_memory_scope_incomplete');
  for(const {id}of entries){
   const record=this.memories.get(owner.assistantId,id);
   if(!record||!owner.allowed(record.content,id))continue;
   const p=record.provenance;
   if(p.profileRef!==owner.profileRef||p.worldRef!==owner.worldRef||p.siteRef!==owner.siteRef||
      !foreign(p.objectRef)||p.automaticMemoryKey!==key(owner,p.objectRef))continue;
   const words=meaningful(record.content);
   if([...wanted].every(word=>words.has(word)))matches.push({itemRef:p.objectRef,siteRef:owner.siteRef,
    description:record.content,memoryId:id});
  }
  if(this.journal.policy(owner)!==revision)return [];
  return matches;
 }
}
