import {createHash} from 'node:crypto';
import type {Database} from '@lifestream/storage-sqlite';
import type {RecoveryJournal} from '../admin/recovery-journal.ts';

type Pin={principalId:string;sourceKey:string;firstImportDigest:string};
export type Marker={principal_id:string;source_key:string;suppression_key:string;first_authoritative_import_at:string;binding_json:string;binding_digest:string;source_scope_digest:string};
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
function pins(snapshot:string):Pin[]{return JSON.parse(snapshot).sourceSafety.acceptedImports??[];}
export function addedPins(before:string,after:string){return pins(after).slice(pins(before).length);}

// Contains only first-import policy metadata. Raw records and delivery receipts stay in the
// ordinary atomic import transaction. The singleton survives a crash between the two stores.
export class HealthImportRecovery {
  constructor(private db:Database,private journal:RecoveryJournal,private verify:(pin:Pin)=>boolean){
    db.exec('CREATE TABLE IF NOT EXISTS health_import_pending_marker_commit (id INTEGER PRIMARY KEY CHECK(id=1),before_hash TEXT NOT NULL,after_hash TEXT NOT NULL,markers TEXT NOT NULL,markers_hash TEXT NOT NULL)');
  }
  clear(){this.db.connection.prepare('DELETE FROM health_import_pending_marker_commit WHERE id=1').run();}
  stage(before:string,after:string,markers:Marker[]){
    const added=addedPins(before,after);
    if(markers.length!==added.length||added.length>64)throw Error('health_marker_set_mismatch');
    if(!added.length)return;
    for(const [i,p] of added.entries()){
      const row=markers[i]!;
      if(row.principal_id!==p.principalId||row.source_key!==p.sourceKey)throw Error('health_marker_identity_mismatch');
    }
    const body=JSON.stringify(markers);
    this.db.durableTransaction(()=>this.db.connection.prepare('INSERT INTO health_import_pending_marker_commit VALUES(1,?,?,?,?)').run(hash(before),hash(after),body,hash(body)));
  }
  recover(){
    const sql=this.db.connection;
    if(!sql.prepare('SELECT 1 FROM health_import_pending_marker_commit WHERE id=1').get())return;
    this.db.durableTransaction(()=>{
      const row=sql.prepare('SELECT * FROM health_import_pending_marker_commit WHERE id=1').get();
      if(!row)return;
      const journal=this.journal.importSnapshot(),current=hash(journal);
      if(current===row.before_hash){this.clear();return;}
      if(current!==row.after_hash||typeof row.markers!=='string'||hash(row.markers)!==row.markers_hash)throw Error('health_marker_recovery_requires_review');
      const markers:Marker[]=JSON.parse(row.markers);
      if(!Array.isArray(markers)||!markers.length||markers.length>64)throw Error('health_marker_count');
      const added=pins(journal).slice(-markers.length);
      const insert=sql.prepare('INSERT INTO mobile_context_policy_records(principal_id,source_key,suppression_key,first_authoritative_import_at,binding_json,binding_digest,source_scope_digest) VALUES(?,?,?,?,?,?,?)');
      for(const [i,m] of markers.entries()){
        const p=added[i];
        if(!p||p.principalId!==m.principal_id||p.sourceKey!==m.source_key||sql.prepare('SELECT 1 FROM mobile_context_records WHERE principal_id=? AND source_key=?').get(m.principal_id,m.source_key))throw Error('health_marker_recovery_conflict');
        insert.run(m.principal_id,m.source_key,m.suppression_key,m.first_authoritative_import_at,m.binding_json,m.binding_digest,m.source_scope_digest);
        if(!this.verify(p))throw Error('health_marker_proof_mismatch');
      }
      sql.prepare('UPDATE recovery_source_projection SET epoch=? WHERE singleton=1').run(JSON.parse(journal).sourceSafety.epoch);
      this.clear();
    });
  }
}
