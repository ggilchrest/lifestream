import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {loadCalendarBasicMigrations} from "../mobile-calendar-migrations.ts";

export interface MigrationRecord { id: number; name: string; digest: string; appliedAt: string; }
export interface Migration { id: number; name: string; sql: string; digest: string; }

const migrationDirectory = dirname(fileURLToPath(import.meta.url));

/** Historical selected core; explicit mobile and research plans build on this exact ledger. */
export function loadCoreMigrations(): Migration[] {
  return [
    [1, "initial", "0001_initial.sql"],
    [2, "assistant_profiles", "0002_assistant_profiles.sql"],
    [3, "adaptations", "0003_adaptations.sql"],
    [4, "memory", "0004_memory.sql"],
    [5, "prepared_context", "0005_prepared_context.sql"],
    [6, "dreaming", "0006_dreaming.sql"],
    [7, "sessions", "0007_sessions.sql"],
    [8, "trace_outbox", "0008_trace_outbox.sql"],
    [9, "human_authority", "0009_human_authority.sql"],
    [11, "capability_cache", "0011_capability_cache.sql"],
    [12, "skills_proposals", "0012_skills_proposals.sql"],
    [13, "endpoints", "0013_endpoints.sql"],
    [14, "memory_lifecycle", "0014_memory_lifecycle.sql"],
    [15, "adaptation_lifecycle", "0015_adaptation_lifecycle.sql"],
    [16, "initiative_ledger", "0016_initiative_ledger.sql"],
    [17, "local_auth", "0017_local_auth.sql"],
    [18, "profile_builder", "0018_profile_builder.sql"],
    [19, "user_profiles", "0019_user_profiles.sql"],
    [20, "understanding", "0020_understanding.sql"],
    [21, "understanding_review", "0021_understanding_review.sql"],
    [22, "understanding_candidates", "0022_understanding_candidates.sql"],
    [23, "initiative_delivery", "0023_initiative_delivery.sql"],
    [24, "initiative_inference", "0024_initiative_inference.sql"],
    [25, "initiative_playback", "0025_initiative_playback.sql"],
    [26, "initiative_expression", "0026_initiative_expression.sql"],
    [27, "governed_admissions", "0027_governed_admissions.sql"],
    [28, "tool_invocations", "0028_tool_invocations.sql"],
    [29, "tool_recovery", "0029_tool_recovery.sql"],
    [30, "canonical_grants", "0030_canonical_grants.sql"],
    [31, "canonical_authority_evidence", "0031_canonical_authority_evidence.sql"],
    [32, "canonical_preparations", "0032_canonical_preparations.sql"],
    [33, "canonical_dispatch", "0033_canonical_dispatch.sql"],
    [34, "canonical_dispatch_observations", "0034_canonical_dispatch_observations.sql"],
    [35, "fixture_capability_snapshots", "0035_fixture_capability_snapshots.sql"],
    [36, "pwce_admission_custody", "0036_pwce_admission_custody.sql"],
    [37, "pwce_invocation_custody", "0037_pwce_invocation_custody.sql"],
    [38, "pwce_action_preparations", "0038_pwce_action_preparations.sql"],
    [39, "pwce_approval_custody", "0039_pwce_approval_custody.sql"],
    [40, "understanding_source_notes", "0040_understanding_source_notes.sql"],
    [42, "presentation", "0042_presentation.sql"],
    [43, "automatic_memory", "0043_automatic_memory.sql"],
    [44, "endpoint_bindings", "0044_endpoint_bindings.sql"],
    [45, "saved_voices", "0045_saved_voices.sql"],
    [46, "acknowledgments", "0046_acknowledgments.sql"],
    [47, "experiential_learning", "0047_experiential_learning.sql"],
    [48, "experience_context_indexes", "0048_experience_context_indexes.sql"],
    [49, "experience_restore", "0049_experience_restore.sql"],
    [50, "session_endpoint_settings", "0050_session_endpoint_settings.sql"],
    [51, "session_handoff", "0051_session_handoff.sql"],
    [52, "urgent_attention", "0052_urgent_attention.sql"],
    [53, "urgent_away", "0053_urgent_away.sql"],
    [54, "channel_subscriptions", "0054_channel_subscriptions.sql"],
    [55, "telegram_pairings", "0055_telegram_pairings.sql"],
    [56, "telegram_delivery", "0056_telegram_delivery.sql"],
    [57, "telegram_notices", "0057_telegram_notices.sql"],
    [58, "telegram_notice_authority", "0058_telegram_notice_authority.sql"],
    [59, "channel_personal_context", "0059_channel_personal_context.sql"],
    [60, "visual_observation_episodes", "0060_visual_observation_episodes.sql"],
    [61, "game_activity", "0061_game_activity.sql"],
    [62, "activity_checkpoints", "0062_activity_checkpoints.sql"],
    [63, "game_start_claims", "0063_game_start_claims.sql"],
    [64, "game_experience", "0064_game_experience.sql"],
    [65, "game_help", "0065_game_help.sql"],
    [66, "game_advice_custody", "0066_game_advice_custody.sql"],
    [67, "activity_controller_reservations", "0067_activity_controller_reservations.sql"],
    [68, "game_host_dispatch", "0068_game_host_dispatch.sql"],
    [69, "memory_proposals", "0069_memory_proposals.sql"],
    [70, "conversation_history", "0070_conversation_history.sql"],
    [71, "conversation_content_fences", "0071_conversation_content_fences.sql"],
    [72, "desktop_sessions", "0072_desktop_sessions.sql"],
    [73, "conversation_until_deletion", "0073_conversation_until_deletion.sql"],
    [74, "returning_browser_preferences", "0074_returning_browser_preferences.sql"],
    [75, "autonomy", "0075_autonomy.sql"],
    [76, "conversation_message_actions", "0076_conversation_message_actions.sql"],
    [77, "voice_reference_library", "0077_voice_reference_library.sql"]
  ].map(([id, name, file]) => {
    const sql = readFileSync(join(migrationDirectory, file as string), "utf8");
    return { id: id as number, name: name as string, sql, digest: createHash("sha256").update(sql).digest("hex") };
  });
}

/** Public default retains the exact historical personal-list cohort and its
 * selected list-only dependencies. No mobile, catalog, Health or research
 * migration is implicitly selected by this plan. */
export function loadMigrations(): Migration[] {
  return [...loadCoreMigrations(), ...([
    [91, "personal_lists", "0091_personal_lists.sql"],
    [92, "reminder_delivery", "0092_reminder_delivery.sql"],
    [94, "conversation_list_surfaces", "0094_conversation_list_surfaces.sql"],
    [95, "conversation_list_presentation", "0095_conversation_list_presentation.sql"]
  ] as const).map(([id,name,file]) => {
    const sql=readFileSync(join(migrationDirectory,file), "utf8");
    return {id,name,sql,digest:migrationDigest(sql)};
  })];
}

export function migrationDigest(sql: string): string { return createHash("sha256").update(sql).digest("hex"); }

/** Explicit additive research plan; historical default and opt-in cohorts remain byte-identical. */
export function loadResearchMigrations(existing: readonly Migration[] = loadCoreMigrations()): Migration[] {
  const sql=readFileSync(join(migrationDirectory,"0096_research_library.sql"),"utf8");
  const next={id:96,name:"research_library",sql,digest:migrationDigest(sql)};
  const prior=existing.find(m=>m.id===96);
  if(prior&&(prior.name!==next.name||prior.digest!==next.digest||prior.sql!==next.sql))throw Error("research_migration_conflict");
  return [...existing.filter(m=>m.id!==96),next].sort((a,b)=>a.id-b.id);
}
/** Deliberately selected; the historical default and mobile cohorts are unchanged. */
export function loadMessageReactionMigrations(existing: readonly Migration[], combined=false): Migration[] {
  const sql=readFileSync(join(migrationDirectory,'0097_conversation_message_reactions.sql'),'utf8');
  const next={id:97,name:'conversation_message_reactions',sql,digest:migrationDigest(sql)};
  const prior=existing.filter(m=>m.id===97);
  if(prior.length>1||prior.some(m=>m.name!==next.name||m.digest!==next.digest||m.sql!==next.sql))throw Error('reaction_migration_conflict');
  const base=existing.filter(m=>m.id!==97),core=loadCoreMigrations(),ordinary=loadMigrations();
  const same=(plan:readonly Migration[])=>plan.length===base.length&&plan.every((m,i)=>{const row=base[i];return row?.id===m.id&&row.name===m.name&&row.digest===m.digest&&row.sql===m.sql;});
  if(!(combined?[loadResearchMigrations(loadCalendarBasicMigrations(true,true,true))]:[core,ordinary,loadResearchMigrations(core),loadResearchMigrations(ordinary)]).some(same))throw Error('reaction_migration_cohort_not_selected');
  return [...base,next];
}

/** Discovery is explicitly selected only on the exact combined 97 cohort. */
export function loadDiscoveryMigrations(existing: readonly Migration[]): Migration[] {
  const base=loadMessageReactionMigrations(loadResearchMigrations(loadCalendarBasicMigrations(true,true,true)),true);
  const sql=readFileSync(join(migrationDirectory,'0098_discovery_state.sql'),'utf8');
  const next={id:98,name:'discovery_state',sql,digest:migrationDigest(sql)};
  const selected=[...base,next];
  const same=(plan:readonly Migration[])=>plan.length===existing.length&&plan.every((m,i)=>{const r=existing[i];return r?.id===m.id&&r.name===m.name&&r.digest===m.digest&&r.sql===m.sql;});
  if(!same(base)&&!same(selected))throw Error('discovery_migration_cohort_not_selected');
  return selected;
}

/** Email development appends metadata to the already selected host plan.
 * The server still verifies the complete historical migration inventory. */
export function loadEmailSignalMigrations(existing: readonly Migration[]): Migration[] {
  const sql = readFileSync(join(migrationDirectory, '0099_email_signal.sql'), 'utf8');
  const next = { id: 99, name: 'email_signal', sql, digest: migrationDigest(sql) };
  const selected = existing.filter(migration => migration.id === next.id);
  if (selected.length > 1 || selected.some(migration => migration.name !== next.name ||
    migration.digest !== next.digest || migration.sql !== next.sql)) throw Error('email_migration_conflict');
  const base = existing.filter(migration => migration.id !== next.id);
  if (!base.length || base.some((migration, index) => migration.id >= next.id ||
    (index > 0 && base[index - 1]!.id >= migration.id))) throw Error('email_migration_cohort_not_selected');
  return [...base, next];
}

/** Selected only for a local host offering durable submission lookup. */
export function loadConversationDeliveryMigrations(existing:readonly Migration[]): Migration[] {
  const sql=readFileSync(join(migrationDirectory,'0100_conversation_delivery.sql'),'utf8');
  const row={id:100,name:'conversation_delivery',sql,digest:migrationDigest(sql)};
  const base=existing.filter(item=>item.id!==row.id);
  if(existing.length-base.length>1 || existing.some((item,index)=>item.id>100 ||
    index>0&&existing[index-1]!.id>=item.id || item.id===100&&(item.name!==row.name||item.digest!==row.digest||item.sql!==sql)))
    throw Error('conversation_delivery_inventory');
  const core=loadCoreMigrations();
  for(const expected of core){
    const actual=base.find(item=>item.id===expected.id);
    if(!actual||actual.name!==expected.name||actual.digest!==expected.digest||actual.sql!==expected.sql)
      throw Error('conversation_delivery_predecessor');
  }
  return [...base,row];
}
/** Add the optional structured appearance assessment without changing a
 * default, a mobile cohort or the source-episode format. */
export function loadVisualAppearanceMigrations(existing:readonly Migration[]):Migration[]{
  const sql=readFileSync(join(migrationDirectory,'0101_visual_appearance.sql'),'utf8');
  const row={id:101,name:'visual_appearance',sql,digest:migrationDigest(sql)};
  const base=existing.filter(item=>item.id!==row.id);
  if(existing.length-base.length>1||existing.some((item,index)=>item.id>row.id||
     index>0&&existing[index-1]!.id>=item.id||item.id===row.id&&(item.name!==row.name||item.digest!==row.digest||item.sql!==sql)))
    throw Error('visual_appearance_inventory');
  for(const source of loadCoreMigrations()){
    const actual=base.find(item=>item.id===source.id);
    if(!actual||source.name!==actual.name||source.digest!==actual.digest||source.sql!==actual.sql)throw Error('visual_appearance_predecessor');
  }
  return [...base,row];
}

/** Check the optional tail before handing the original bytes back to an
 * existing cohort verifier. Unselected or changed inventory still fails. */
export function beforeVisualAppearance<T extends {id:unknown;name:unknown;digest:unknown}>(actual:T[],selected:boolean,objectAssistance=false,experienceHistory=false):T[]{
  if(experienceHistory&&actual.some(r=>r.id===103)){
    const known=loadExperienceHistoryMigrations(loadCoreMigrations()).at(-1)!;
    const last=actual.at(-1);
    if(!last||last.id!==known.id||last.name!==known.name||last.digest!==known.digest||actual.filter(r=>r.id===known.id).length!==1)
      throw Error('experience_history_inventory');
    actual=actual.slice(0,-1);
  }
  if(objectAssistance&&actual.some(r=>r.id===102)){
    const known=loadObjectAssistanceMigrations(loadCoreMigrations()).at(-1)!;
    const last=actual.at(-1);
    if(!last||last.id!==known.id||last.name!==known.name||last.digest!==known.digest||actual.filter(r=>r.id===known.id).length!==1)
      throw Error('object_assistance_inventory');
    actual=actual.slice(0,-1);
  }
  if(!selected||!actual.some(item=>item.id===101))return actual;
  const known=loadVisualAppearanceMigrations(loadCoreMigrations()).at(-1)!;
  const last=actual.at(-1);
  if(!last||last.id!==known.id||last.name!==known.name||last.digest!==known.digest||actual.filter(item=>item.id===known.id).length!==1)
    throw Error('visual_appearance_inventory');
  return actual.slice(0,-1);
}

/** Add only the approved optional operation journal. Older plans remain
 * explicit. No version in a predecessor cohort is renumbered. */
export function loadObjectAssistanceMigrations(existing:readonly Migration[]):Migration[]{
 const sql=readFileSync(join(migrationDirectory,'0102_object_assistance.sql'),'utf8');
 const row={id:102,name:'object_assistance',sql,digest:migrationDigest(sql)};
 if(existing.some((m,i)=>m.id>row.id||i>0&&existing[i-1]!.id>=m.id||
    m.id===row.id&&(m.sql!==row.sql||m.name!==row.name||m.digest!==row.digest)))
  throw Error('object_assistance_inventory');
 for(const required of loadCoreMigrations()){
  const prior=existing.find(r=>r.id===required.id);
  if(!prior||prior.name!==required.name||prior.digest!==required.digest||prior.sql!==required.sql)
   throw Error('object_assistance_predecessor');
 }
 return [...existing.filter(m=>m.id!==row.id),row];
}

/** Only an explicitly selected history plan appends the two derived indexes. */
export function loadExperienceHistoryMigrations(existing:readonly Migration[]):Migration[]{
  const sql=readFileSync(join(migrationDirectory,'0103_experience_history_indexes.sql'),'utf8');
  const row={id:103,name:'experience_history_indexes',sql,digest:migrationDigest(sql)};
  if(existing.some((m,i)=>m.id>row.id||i>0&&existing[i-1]!.id>=m.id||
     m.id===row.id&&(m.sql!==row.sql||m.name!==row.name||m.digest!==row.digest)))
    throw Error('experience_history_inventory');
  const byId=new Map(existing.map(m=>[m.id,m]));
  for(const required of loadCoreMigrations()){
    const prior=byId.get(required.id);
    if(!prior||prior.name!==required.name||prior.digest!==required.digest||prior.sql!==required.sql)
      throw Error('experience_history_predecessor');
  }
  return [...existing.filter(m=>m.id!==row.id),row];
}
