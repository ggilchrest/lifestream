import type {PreparedWorldLease} from '@lifestream/runtime/context/world';

type Current=()=>boolean;
type Turn={isCurrent:Current;admitWorld?:Current};

// Remember only callback identities, never the result of checking them.
// No serializable property or external provider response can make a lease
// the current owner of a host turn.
const owners=new WeakMap<PreparedWorldLease,Current>();
const bound=new WeakMap<Turn,PreparedWorldLease>();

/** Internal adapter contract. Both checks include the original owner and
 * admission is stricter than snapshot currency. A later cache replacement
 * may invalidate admission while leaving an admitted snapshot intact. */
export function ownerCheckedLease(owner:{isCurrent:Current},lease:PreparedWorldLease){
  const guard=Object.getOwnPropertyDescriptor(owner,'isCurrent')?.value;
  if(Object.isFrozen(owner)&&typeof guard==='function'){
    Object.freeze(lease);
    owners.set(lease,guard);
  }
  return lease;
}

export function attachWorldGuards(turn:Turn,lease:PreparedWorldLease){
  const current=turn.isCurrent;
  turn.admitWorld=lease.isCurrent;
  if(owners.get(lease)===current){
    // The lease invokes this exact predicate, including on every packet.
    turn.isCurrent=lease.isSnapshotCurrent;
    bound.set(turn,lease);
  }else{
    bound.delete(turn);
    turn.isCurrent=()=>current()&&lease.isSnapshotCurrent();
  }
}

export function hostAdmissionCurrent(turn:Turn|undefined):boolean{
  if(!turn)return true;
  const lease=bound.get(turn);
  const same=()=>turn.isCurrent===lease?.isSnapshotCurrent&&turn.admitWorld===lease?.isCurrent;
  // A later memory, grounding or other owner can add its own condition.
  // Only the original pair can share an admission check.
  if(lease&&same())return lease.isCurrent()&&same();
  return turn.isCurrent()&&(!turn.admitWorld||turn.admitWorld());
}
