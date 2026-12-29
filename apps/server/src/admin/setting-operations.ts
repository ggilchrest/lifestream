import type {Database} from '@lifestream/storage-sqlite';
import {AuthenticationError,type LocalAuthentication,type LocalContext} from '../auth/local-auth.ts';

// Receipt-only journal, deliberately outside the owner payload. A crash
// between a commit and its receipt leaves "unknown", never "not applied".
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
type Profile={database:Database;auth:LocalAuthentication;actor:LocalContext;current:()=>boolean};
type Receipt={assistant_id:string|null;result:'applied'|'refused'|'unknown';revision:number;observed_at:string};
function scope(profile:Profile){
  const {actor,auth}=profile;
  auth.assertCurrent(actor);
  if(!actor.effectiveContext||!profile.current())throw new AuthenticationError(403,'settings_scope_changed');
  return [actor.principalId,actor.effectiveContext.effectiveUserId,actor.sessionId,actor.effectiveContext.generation,
    actor.effectiveContext.authorityRevision] as const;
}
const exists=(db:Database)=>db.connection.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='settings_operation_receipts'").get();
export function reviewSettingOperation(profile:Profile,id:string){
  if(!uuid.test(id))throw new AuthenticationError(422,'invalid_settings_operation');
  const {database,auth,actor}=profile,identity=scope(profile);
  const receipt=exists(database)?database.connection.prepare(`SELECT assistant_id,result,revision,observed_at
    FROM settings_operation_receipts WHERE operation_id=? AND actor_id=? AND effective_user_id=? AND session_id=?
    AND generation=? AND authority_revision=?`).get(id,...identity) as Receipt|undefined:undefined;
  if(receipt?.assistant_id&&!auth.canAdminister(actor,receipt.assistant_id))throw new AuthenticationError(403,'settings_scope_changed');
  scope(profile);
  return {schemaVersion:'1.0.0',operationId:id,outcome:receipt?.result??'unknown',
    revision:receipt?.revision??0,observedAt:receipt?.observed_at??null};
}

export function observeSettingOperation<R extends {status:number}>(profile:Profile,id:unknown,path:string,execute:()=>R):R{
  const complete=reserveSettingOperation(profile,id,path);
  const result=execute();
  complete(result.status);
  return result;
}

export function reserveSettingOperation(profile:Profile,id:unknown,path:string){
  if(typeof id!=='string'||!uuid.test(id))throw new AuthenticationError(422,'invalid_settings_operation');
  const {database,auth,actor}=profile,identity=scope(profile);
  const assistantId=path.match(/^\/api\/admin\/v1\/assistants\/([^/]+)(?:\/|$)/)?.[1]??null;
  if(assistantId&&(!uuid.test(assistantId)||!auth.canAdminister(actor,assistantId)))throw new AuthenticationError(403,'assistant_scope_denied');
  if(!assistantId&&!/^\/api\/admin\/v1\/people\/me(?:\/|$)/.test(path))throw new AuthenticationError(422,'unsupported_setting_target');
  database.transaction(tx=>{
    tx.run(`CREATE TABLE IF NOT EXISTS settings_operation_receipts(
      operation_id TEXT PRIMARY KEY,actor_id TEXT NOT NULL,effective_user_id TEXT NOT NULL,session_id TEXT NOT NULL,
      generation INTEGER NOT NULL,authority_revision INTEGER NOT NULL,assistant_id TEXT,result TEXT NOT NULL
      CHECK(result IN ('unknown','applied','refused')),revision INTEGER NOT NULL,observed_at TEXT NOT NULL)`);
    if(tx.get('SELECT 1 FROM settings_operation_receipts WHERE operation_id=?',id))
      throw new AuthenticationError(409,'settings_operation_exists');
    if(tx.get<{n:number}>('SELECT COUNT(*) AS n FROM settings_operation_receipts WHERE session_id=?',actor.sessionId)!.n>=10000)
      throw new AuthenticationError(429,'settings_operation_capacity');
    tx.run("INSERT INTO settings_operation_receipts VALUES(?,?,?,?,?,?,?,'unknown',1,?)",id,...identity,assistantId,new Date().toISOString());
    scope(profile);
  });
  scope(profile);
  return (status:number)=>{
  // Never infer a final outcome from an accepted job, crash or unavailable
  // result. Domain-specific completion is always read from its actual owner.
  const settled=status>=200&&status<300&&status!==202?'applied':
    [400,401,403,404,405,409,422,423].includes(status)?'refused':'unknown';
  database.connection.prepare('UPDATE settings_operation_receipts SET revision=2,result=?,observed_at=? WHERE operation_id=?')
    .run(settled,new Date().toISOString(),id);
  scope(profile);
  };
}
