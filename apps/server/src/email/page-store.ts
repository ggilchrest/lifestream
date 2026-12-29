import { createHash, randomUUID } from 'node:crypto';
import type { Database } from '@lifestream/storage-sqlite';
import type { EmailLocation } from './contract.ts';
import { emailLocationKey, type EmailPageCommit } from './page-worker.ts';

export type EmailPageGrant = {
  id: string;
  ownerId: string;
  assistantId: string;
  relationshipId: string;
  revision: string;
  stage: 'preview' | 'live';
};

const sourceKey = (location: EmailLocation) =>
  createHash('sha256').update(emailLocationKey(location)).digest('hex');

/** The calling owner holds display fields outside SQLite and only publishes
 * those fields after this transaction returns the corresponding opaque IDs. */
export class EmailPageStore {
  constructor(private readonly database: Database) {}

  seen(grant: EmailPageGrant, location: EmailLocation): boolean {
    return !!this.database.readGet(
      'SELECT id FROM email_signal_item WHERE account_id=? AND source_key=? AND stage=?',
      grant.id, sourceKey(location), grant.stage,
    );
  }

  commit(grant: EmailPageGrant, page: EmailPageCommit, now: number, alertsAllowed = false,
    ids = page.entries.map(() => randomUUID()),
    quality?: { legitimate: number; missed: number },
  ): readonly string[] | undefined {
    if (ids.length !== page.entries.length) throw Error('email_page_identity_mismatch');
    const live = grant.stage === 'live';
    return this.database.transaction(tx => {
      const account = tx.get<{
        live_cursor: string | null;
        preview_cursor: string | null;
        preview_ref: string | null;
        paused: number;
        briefing: number;
        urgent: number;
        catching_up: number;
        preview_expires_at: number | null;
      }>(
        'SELECT * FROM email_signal_account WHERE id=? AND owner_id=? AND assistant_id=? AND relationship_id=? AND revision=?',
        grant.id, grant.ownerId, grant.assistantId, grant.relationshipId, grant.revision,
      );
      if (!account || account.paused || (live ? !account.briefing || account.live_cursor !== page.from :
        account.preview_expires_at === null || account.preview_expires_at <= now || account.preview_cursor !== page.from)) return;

      const expires = live ? now + 30 * 86_400_000 : account.preview_expires_at;
      page.entries.forEach((entry, index) => {
        const key = sourceKey('message' in entry ? entry.message.location : entry.location);
        const received = 'message' in entry ? Date.parse(entry.message.receivedAt) : NaN;
        const deadline = 'triage' in entry && entry.triage.deadline !== null ? Date.parse(entry.triage.deadline) : NaN;
        const alertExpires = live && !account.catching_up && !page.replay && account.urgent && alertsAllowed &&
          'triage' in entry && !entry.triage.coverage?.partial && entry.triage.classification === 'urgent' &&
          received <= now && received > now - 300_000 && deadline > now ? Math.min(received + 300_000, deadline) : null;
        const row = tx.get<{ id: string }>(
          'INSERT INTO email_signal_item(account_id, source_key, id, stage, preview_ref, expires_at, alert_pending, alert_expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ' +
          'ON CONFLICT(account_id, source_key, stage) DO NOTHING RETURNING id',
          grant.id, key, ids[index], grant.stage, live ? null : account.preview_ref, expires, Number(alertExpires !== null), alertExpires,
        );
        if (!row) throw Error('email_page_replay_conflict');
      });
      if (live) {
        tx.run('UPDATE email_signal_account SET live_cursor=?, last_attempt_at=?, last_sync_at=COALESCE(?,last_sync_at), catching_up=?, error=NULL WHERE id=?',
          page.to, now, page.complete ? now : null, Number(account.catching_up && !page.complete), grant.id);
      } else {
        tx.run(`UPDATE email_signal_account SET preview_cursor=?, preview_complete=?, last_attempt_at=?,
          preview_scanned=preview_scanned+?, preview_unresolved=preview_unresolved+?, preview_legitimate=?, preview_missed=?,
          error=CASE WHEN ? THEN NULL ELSE error END WHERE id=?`,
          page.to, Number(page.complete), now, page.entries.length, page.entries.filter(entry => 'unavailable' in entry).length,
          quality?.legitimate ?? null, quality?.missed ?? null,
          Number(page.complete), grant.id);
      }
      return ids;
    });
  }

  claimAlert(grant: EmailPageGrant, id: string, now: number): boolean {
    if (grant.stage !== 'live') return false;
    return this.database.transaction(tx => !!tx.get(
      `UPDATE email_signal_item SET alert_pending=0
        WHERE id=? AND account_id=? AND stage='live' AND alert_pending=1 AND alert_expires_at>?
        AND EXISTS (SELECT 1 FROM email_signal_account WHERE id=? AND owner_id=? AND assistant_id=?
          AND relationship_id=? AND revision=? AND briefing=1 AND urgent=1 AND paused=0 AND error IS NULL)
        RETURNING id`,
      id, grant.id, now, grant.id, grant.ownerId, grant.assistantId, grant.relationshipId, grant.revision,
    ));
  }
}
