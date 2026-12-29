import { createHash, randomUUID } from 'node:crypto';
import type { Database } from '@lifestream/storage-sqlite';
import { EmailConnectionTests, type EmailOwnerScope } from './connection-tests.ts';
import type { EmailCredential, EmailFeedback, EmailLocation, MailboxProviderFactory, MailboxProviders, OAuthAttempt } from './contract.ts';
import type { EmailCredentialVault } from './credential-vault.ts';
import { emailLocationKey, processEmailPage } from './page-worker.ts';
import { EmailPageStore } from './page-store.ts';
import type { EmailTriage } from './contract.ts';
import type { EmailProjectionStorage } from './protected-storage.ts';
import { EMAIL_EXCERPT_LIMIT, validateEmailPreviewQuality, type EmailQualityObservation } from './triage.ts';
import type { EmailSignalOptions } from './options.ts';

const DAY = 86_400_000;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
type Account = {
  id: string; owner_id: string; relationship_id: string; assistant_id: string;
  credential_ref: string; identity_ref: string; provider: 'imap' | 'gmail' | 'outlook'; revision: string; preview_complete: number; preview_until: number | null;
  preview_expires_at: number | null; preview_cursor: string | null; live_cursor: string | null;
  preview_ref: string | null; preview_scanned: number; preview_unresolved: number; preview_legitimate: number | null; preview_missed: number | null;
  briefing: number; urgent: number; paused: number; quality_reviewed: number; quality_ref: string | null;
  error: string | null; last_sync_at: number | null; last_attempt_at: number | null;
};
type Actor = EmailOwnerScope & { contextRef: string; current(): boolean; deliver(): boolean; signal: AbortSignal };
export type EmailDisplayProjection = {
  accountId: string; accountLabel: string; location: EmailLocation; sender: string; subject: string;
  receivedAt: string; triage: EmailTriage; expires: number; sourceDigest?:string;
};
type Item = { id: string; feedback: EmailFeedback | null; alert_pending: number; alert_expires_at: number | null; expires_at: number };
type Configuration = {
  database: Database;
  mailbox: MailboxProviders;
  forAccount?: MailboxProviderFactory;
  vault: EmailCredentialVault;
  projections?: EmailProjectionStorage<EmailDisplayProjection>;
  prepareClassifier(accountId: string): {
    current(): boolean;
    classify(input: { text: string; receivedAt: string; signal: AbortSignal; current: () => boolean }): Promise<EmailTriage | undefined>;
  } | undefined;
  enabled(): boolean;
  grantCurrent(scope: Omit<EmailOwnerScope, 'sessionId'>): boolean;
  quality?: EmailSignalOptions['quality'];
  alertsAllowed?(): boolean;
  now?: () => number;
  schedulerNow?: () => number;
};

export class EmailSignalError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}
const unavailable = () => new EmailSignalError(404, 'email_unavailable');
const changed = () => new EmailSignalError(409, 'email_scope_changed');
const invalid = () => new EmailSignalError(422, 'email_request_invalid');
const mailSourceDigest=(text:string)=>createHash('sha256').update(text,'utf8').digest('hex');
const instant = (time: number) => new Date(time).toISOString();
const mailboxIdentity = (ownerId: string, accountId: string, credential: EmailCredential) => {
  const binding = credential.provider === 'imap'
    ? [credential.host.toLowerCase().replace(/\.$/u, ''), credential.port]
    : [credential.subject];
  return createHash('sha256').update(JSON.stringify([ownerId, accountId, credential.provider, credential.address, ...binding])).digest('hex');
};
const text = (value: unknown, max: number) => {
  if (typeof value !== 'string' || !value || value.length > max) throw invalid();
  return value;
};

export class EmailSignalService {
  private readonly tests: EmailConnectionTests;
  private readonly pages: EmailPageStore;
  private readonly displays = new Map<string, EmailDisplayProjection>();
  private readonly claims = new Map<string, AbortController>();
  private readonly originals = new Map<string, { accountId: string; controller: AbortController; current: () => boolean }>();
  private readonly due = new Map<string, number>();
  private readonly failures = new Map<string, number>();
  private readonly preview = new Map<string, Actor>();
  private readonly previewEvidence = new Map<string, EmailQualityObservation[]>();
  private readonly oauth = new Map<string, {
    actor: EmailOwnerScope; contextRef: string; nonce: string; attempt: OAuthAttempt; expires: number; account?: Account;
  }>();
  private readonly shutdown = new AbortController();
  private readonly now: () => number;
  private readonly schedulerNow: () => number;
  private timer?: ReturnType<typeof setInterval>;
  private nextCleanupAt = 0;

  constructor(private readonly configuration: Configuration) {
    this.now = configuration.now ?? Date.now;
    this.schedulerNow = configuration.schedulerNow ?? (() => performance.now());
    this.tests = new EmailConnectionTests(configuration.mailbox, configuration.vault, this.now);
    this.pages = new EmailPageStore(configuration.database);
  }

  start() {
    if (this.timer || this.shutdown.signal.aborted) return;
    this.database.transaction(tx => {
      tx.run('UPDATE email_signal_account SET catching_up=1 WHERE briefing=1');
      tx.run('UPDATE email_signal_item SET alert_pending=0 WHERE alert_pending=1');
    });
    this.timer = setInterval(() => this.tick(), 500);
    this.timer.unref();
  }

  close() {
    this.shutdown.abort();
    clearInterval(this.timer);
    this.tests.close();
    for (const controller of this.claims.values()) controller.abort();
    for (const { controller } of this.originals.values()) controller.abort();
    this.preview.clear();
    this.previewEvidence.clear();
    this.oauth.clear();
    this.displays.clear();
  }

  private get database() { return this.configuration.database; }
  private enabled() { return !this.shutdown.signal.aborted && this.configuration.enabled(); }
  private assert(actor: Actor) {
    if (!this.enabled() || !actor.current() || actor.signal.aborted) throw changed();
  }
  private rows(owner: Omit<EmailOwnerScope, 'sessionId'>) {
    return this.database.readAll<Account>(
      'SELECT * FROM email_signal_account WHERE owner_id=? AND assistant_id=? AND relationship_id=? ORDER BY id LIMIT 32',
      owner.ownerId, owner.assistantId, owner.relationshipId,
    );
  }
  private account(id: string) {
    return this.database.readGet<Account>('SELECT * FROM email_signal_account WHERE id=?', id);
  }
  private scope(account: Account) {
    return { ownerId: account.owner_id, assistantId: account.assistant_id, relationshipId: account.relationship_id };
  }
  private grant(account: Account, stage: 'preview' | 'live') {
    return { id: account.id, ...this.scope(account), revision: account.revision, stage };
  }
  private getAccount(actor: Actor, value: unknown) {
    this.assert(actor);
    const id = text(value, 36);
    if (!uuid.test(id)) throw invalid();
    const account = this.account(id);
    if (!account || account.owner_id !== actor.ownerId || account.assistant_id !== actor.assistantId ||
      account.relationship_id !== actor.relationshipId) throw unavailable();
    return account;
  }
  private credential(account: Account) {
    return this.configuration.vault.load({ ownerId: account.owner_id, accountId: account.id }, account.credential_ref);
  }
  private quality(account: Account) {
    const previewRef = account.preview_ref;
    if (!previewRef || !account.preview_complete || (account.preview_expires_at ?? 0) <= this.now() ||
      account.preview_legitimate === null || account.preview_missed === null) return;
    return validateEmailPreviewQuality({
      previewRef, legitimate: account.preview_legitimate, missed: account.preview_missed,
    }, previewRef, account.preview_scanned);
  }

  private previewStatus(account: Account) {
    if (account.preview_expires_at === null || account.preview_expires_at <= this.now()) return 'not_run';
    if (account.preview_complete) return 'complete';
    return this.preview.has(account.id) ? 'running' : 'incomplete';
  }
  private current(account: Account) {
    if (!this.enabled()) return false;
    const selected = this.account(account.id);
    return selected?.revision === account.revision && selected.credential_ref === account.credential_ref &&
      this.configuration.grantCurrent(this.scope(account));
  }
  private transport(account: Account, current: () => boolean) {
    return this.configuration.forAccount?.(async (previous, replacement, signal) => {
      if (previous.provider !== replacement.provider || previous.subject !== replacement.subject ||
        previous.address !== replacement.address || signal.aborted || !current()) throw changed();
      const oldRef = account.credential_ref;
      const scope = { ownerId: account.owner_id, accountId: account.id };
      const saved = await this.configuration.vault.load(scope, oldRef);
      if (!saved || saved.provider === 'imap' || saved.provider !== previous.provider ||
        saved.subject !== previous.subject || saved.address !== previous.address ||
        saved.refreshToken !== previous.refreshToken || signal.aborted || !current()) throw changed();
      const updated = await this.configuration.vault.stage(scope, replacement);
      let committed = false;
      try {
        committed = !signal.aborted && current() && !!this.database.transaction(tx => tx.get(
          'UPDATE email_signal_account SET credential_ref=? WHERE id=? AND owner_id=? AND revision=? AND credential_ref=? RETURNING id',
          updated, account.id, account.owner_id, account.revision, oldRef,
        ));
        if (!committed) throw changed();
        account.credential_ref = updated;
      } finally {
        await this.configuration.vault.revoke(scope, committed ? oldRef : updated);
      }
    }) ?? this.configuration.mailbox;
  }
  private async metadata(actor: Actor, account: Account) {
    const scope = this.scope(account);
    let credential;
    for (let attempt = 0; ; attempt++) {
      credential = await this.credential(account);
      this.assert(actor);
      if (this.current(account)) break;
      const next = this.account(account.id);
      if (attempt >= 2 || !next || next.owner_id !== scope.ownerId ||
        next.assistant_id !== scope.assistantId || next.relationship_id !== scope.relationshipId ||
        !this.configuration.grantCurrent(scope)) throw changed();
      account = next;
    }
    return {
      id: account.id, provider: account.provider,
      label: credential?.address ?? 'Email account', address: credential?.address ?? '',
      status: !credential || account.error === 'reconnect' ? 'reconnect' :
        account.paused ? 'paused' : account.error === 'stale_generation' ? 'stale' :
          this.claims.has(account.id) ? 'syncing' : account.error ? 'error' :
            account.briefing && account.last_sync_at !== null && this.now() - account.last_sync_at > DAY ? 'stale' : 'connected',
      lastSyncAt: account.last_sync_at === null ? null : instant(account.last_sync_at),
      lastAttemptAt: account.last_attempt_at === null ? null : instant(account.last_attempt_at),
      error: credential ? account.error : 'reconnect',
      briefing: !!account.briefing, urgent: !!account.urgent, revision: account.revision,
      reconnectRequiresRemoval: !credential && account.provider !== 'imap',
      previewStatus: this.previewStatus(account),
      alertsEligible: !!account.urgent || (!!account.quality_reviewed &&
        account.quality_ref === account.preview_ref && !account.preview_unresolved && !!this.quality(account)),
    };
  }

  async handle(actor: Actor, method: string, operation: string, body: Record<string, unknown>) {
    this.assert(actor);
    if (method === 'GET' && operation === 'accounts') {
      return { accounts: await Promise.all(this.rows(actor).map(account => this.metadata(actor, account))),
        providers: { imap: this.configuration.mailbox.available('imap'),
          gmail: !!this.configuration.forAccount && this.configuration.mailbox.available('gmail'),
          outlook: !!this.configuration.forAccount && this.configuration.mailbox.available('outlook') } };
    }
    if (method === 'GET' && operation === 'signals') {
      const accounts = this.rows(actor).filter(account => account.briefing && !account.paused &&
        !account.error && this.current(account));
      const groups = await Promise.all(accounts.map(account => this.items(actor, account, 'live')));
      this.assert(actor);
      return { signals: groups.flatMap((items, index) => this.current(accounts[index]!)
        ? items.filter(item => item.classification !== 'no_signal') : []) };
    }
    if (method !== 'POST') throw unavailable();
    if (operation === 'oauth/start') {
      const provider = body.provider;
      if ((provider !== 'gmail' && provider !== 'outlook') ||
        !this.configuration.forAccount || !this.configuration.mailbox.available(provider)) throw unavailable();
      if (this.oauth.size >= 32) throw changed();
      const account = body.accountId === undefined ? undefined : this.getAccount(actor, body.accountId);
      if (account) {
        const credential = await this.credential(account);
        if (!credential) throw new EmailSignalError(409, 'email_oauth_remove_then_connect');
        if (credential.provider !== provider) throw changed();
      }
      this.assert(actor);
      const attempt = this.configuration.mailbox.startOAuth(provider);
      const nonce = randomUUID();
      this.oauth.set(attempt.state, {
        actor: { ownerId: actor.ownerId, assistantId: actor.assistantId, relationshipId: actor.relationshipId, sessionId: actor.sessionId },
        contextRef: actor.contextRef, nonce, attempt, expires: this.now() + 120_000, ...(account ? { account } : {}),
      });
      return { authorizationUrl: attempt.authorizationUrl, callbackNonce: nonce };
    }
    if (operation === 'test') {
      if (body.provider !== 'imap') throw invalid();
      const account = body.accountId === undefined ? undefined : this.getAccount(actor, body.accountId);
      if (account && account.provider !== 'imap') throw changed();
      const port = body.port ?? 993;
      if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) throw invalid();
      const credential = { provider: 'imap' as const, address: text(body.address, 320), host: text(body.host, 253),
        port, password: text(body.password, 4096) };
      if (account && account.identity_ref !== mailboxIdentity(actor.ownerId, account.id, credential)) {
        throw new EmailSignalError(409, 'email_mailbox_identity_changed');
      }
      return this.tests.test({
        owner: actor, signal: actor.signal, current: () => actor.current() && this.enabled() && (!account || this.current(account)),
        credential,
        ...(account ? { reconnect: { accountId: account.id, reference: account.credential_ref } } : {}),
      });
    }
    if (operation === 'connect') {
      let connected: string | undefined;
      await this.tests.consume(text(body.testId, 36), actor, () => this.enabled() && actor.current(), input => {
        this.assert(actor);
        const { accountId, priorReference, reference, credential } = input;
        const identity = mailboxIdentity(actor.ownerId, accountId, credential);
        if (priorReference !== null) {
          const account = this.getAccount(actor, accountId);
          if (account.credential_ref !== priorReference || account.identity_ref !== identity) return false;
          this.retire(accountId);
          this.removeProjections(accountId);
          this.database.transaction(tx => {
            tx.run('DELETE FROM email_signal_item WHERE account_id=?', accountId);
            tx.run(`UPDATE email_signal_account SET credential_ref=?, revision=?, preview_cursor=NULL, preview_ref=NULL, preview_scanned=0,
              live_cursor=NULL, preview_expires_at=NULL, preview_until=NULL, preview_complete=0,
              quality_reviewed=0, briefing=0, urgent=0, catching_up=1, error=NULL, paused=0 WHERE id=?`,
              reference, randomUUID(), accountId);
          });
        } else {
          if (this.rows(actor).length >= 32) return false;
          this.database.transaction(tx => tx.run(
            'INSERT INTO email_signal_account(id,owner_id,assistant_id,relationship_id,provider,credential_ref,identity_ref,revision) VALUES (?,?,?,?,?,?,?,?)',
            accountId, actor.ownerId, actor.assistantId, actor.relationshipId, credential.provider, reference, identity, randomUUID(),
          ));
        }
        connected = accountId;
        return true;
      });
      return { account: await this.metadata(actor, this.getAccount(actor, connected)) };
    }
    const account = this.getAccount(actor, body.accountId);
    if (operation === 'manage') return this.manage(actor, account, body);
    if (operation === 'preview') return this.readPreview(actor, account, body.after);
    const id = text(body.signalId, 36);
    const row = this.database.readGet<Item & { stage: 'preview' | 'live';preview_ref:string|null }>(
      'SELECT id, feedback, stage, preview_ref, alert_pending, alert_expires_at, expires_at FROM email_signal_item WHERE account_id=? AND id=? AND expires_at>?',
      account.id, id, this.now(),
    );
    if (!row || !await this.credential(account)) throw unavailable();
    const display = await this.projection(actor, account, row);
    if (!display || !row || display.accountId !== account.id || display.expires <= this.now() ||
      account.paused || account.error || (row.stage === 'live' && !account.briefing) || !this.current(account)) throw unavailable();
    if (operation === 'acknowledge') {
      return { alert: !!account.quality_reviewed && actor.deliver() &&
        this.pages.claimAlert(this.grant(account, row.stage), id, this.now()) };
    }
    if (operation === 'feedback') {
      if (body.value !== 'important' && body.value !== 'not_important') throw invalid();
      this.database.transaction(tx => tx.run('UPDATE email_signal_item SET feedback=? WHERE id=?', body.value, id));
      return { feedback: body.value };
    }
    // The preview grants manual review of a partially read message only.
    // Never promote a preview to live, or request an original to render a card.
    const mayReview=()=>row.stage==='live' || (display.triage.coverage?.partial===true &&
      !!display.sourceDigest && !!account.preview_ref && row.preview_ref===account.preview_ref &&
      (account.preview_expires_at??0)>this.now() && !!account.preview_complete);
    if (operation !== 'original' || !mayReview() ||
        Object.keys(body).sort().join(',')!=='accountId,signalId') throw unavailable();
    if (this.originals.size >= 16 || this.originals.has(actor.sessionId) ||
      (account.provider !== 'imap' && (this.claims.has(account.id) ||
        [...this.originals.values()].some(operation => operation.accountId === account.id)))) throw changed();
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, actor.signal, this.shutdown.signal, AbortSignal.timeout(15_000)]);
    const current = () => !signal.aborted && actor.current() && this.current(account) &&
      this.displays.get(id) === display && display.expires > this.now() && mayReview();
    this.originals.set(actor.sessionId, { accountId: account.id, controller, current });
    try {
      const credential = await this.credential(account);
      if (!credential || !current()) throw changed();
      const original = await this.transport(account, current).original(credential, display.location, signal);
      if (!current() || emailLocationKey(original.location) !== emailLocationKey(display.location) ||
          (display.sourceDigest && mailSourceDigest(original.text)!==display.sourceDigest)) throw unavailable();
      const action=display.sourceDigest&&display.triage.coverage?.partial?display.triage.coverage.action:undefined;
      return { sender: original.sender, subject: original.subject, receivedAt: original.receivedAt,
        text: original.text.slice(0, 64 * 1024), accountLabel: credential.address,
        ...(action?{actionRange:{start:action.start,end:action.end}}:{}) };
    } finally {
      this.originals.delete(actor.sessionId);
    }
  }

  private async readPreview(actor: Actor, requested: Account, afterId: unknown) {
    const progress = (account: Account) => JSON.stringify([
      account.preview_ref, account.preview_cursor, account.preview_complete, account.preview_expires_at,
      account.preview_scanned, account.preview_unresolved, account.preview_legitimate, account.preview_missed,
    ]);
    let account = requested;
    for (let attempt = 0; attempt < 3; attempt++) {
      const all = await this.items(actor, account, 'preview');
      const latest = this.getAccount(actor, requested.id);
      if (!this.current(account) || latest.preview_ref !== requested.preview_ref) throw changed();
      if (progress(account) !== progress(latest)) {
        account = latest;
        continue;
      }
      const status = this.previewStatus(latest);
      const visible = status === 'not_run' ? [] : all;
      const after = afterId === undefined ? 0 : visible.findIndex(item => item.id === afterId) + 1;
      if (afterId !== undefined && after === 0) throw invalid();
      const slice = visible.slice(after, after + 32);
      const quality = status === 'complete' ? this.quality(latest) : undefined;
      const count = status === 'not_run' ? 0 : latest.preview_scanned;
      return {
        status, scanned: count, total: status === 'complete' ? count : null, ...quality,
        signals: slice.filter(item => item.classification === 'urgent'||item.classification === 'briefing'),
        review: slice.filter(item => item.classification === 'review'),
        partial: visible.filter(item=>item.coverage?.partial).length,
        suppressed: slice.filter(item => item.classification === 'no_signal'),
        unresolved: count === 0 ? 0 : Math.max(latest.preview_unresolved, count - visible.length),
        next: after + slice.length < visible.length ? slice.at(-1)?.id : null,
      };
    }
    throw changed();
  }

  oauthSession(state: string, nonce: string, issuer?: string): string | undefined {
    const row = this.oauth.get(state);
    if (!this.enabled() || !row || row.expires <= this.now() || row.nonce !== nonce) return;
    if (issuer !== undefined && (row.attempt.provider === 'gmail' ? issuer !== 'https://accounts.google.com' :
      !/^https:\/\/login\.microsoftonline\.com\/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}\/v2\.0$/iu.test(issuer))) return;
    return row.actor.sessionId;
  }

  refuseOAuth(actor: Actor, state: string, nonce: string) {
    this.assert(actor);
    const row = this.oauth.get(state);
    if (this.oauthSession(state, nonce) !== actor.sessionId || row?.contextRef !== actor.contextRef) throw unavailable();
    this.oauth.delete(state);
  }

  async oauthCallback(actor: Actor, state: string, nonce: string, code: string) {
    this.assert(actor);
    const row = this.oauth.get(state);
    if (!row || this.oauthSession(state, nonce) !== actor.sessionId || row.contextRef !== actor.contextRef ||
      row.actor.ownerId !== actor.ownerId || row.actor.relationshipId !== actor.relationshipId ||
      row.actor.assistantId !== actor.assistantId || (row.account && !this.current(row.account))) throw unavailable();
    this.oauth.delete(state);
    const signal = AbortSignal.any([actor.signal, this.shutdown.signal, AbortSignal.timeout(15_000)]);
    const credential = await this.configuration.mailbox.exchangeOAuth(row.attempt, state, text(code, 4096), signal);
    this.assert(actor);
    if (row.account) {
      const previous = await this.credential(row.account);
      if (!previous || previous.provider === 'imap' || previous.provider !== credential.provider ||
        previous.subject !== credential.subject || previous.address !== credential.address) throw changed();
    }
    const tested = await this.tests.test({
      owner: actor, credential, signal,
      current: () => actor.current() && this.enabled() && (!row.account || this.current(row.account)),
      verify: async (candidate, testSignal) => {
        let tested = candidate;
        const mailbox = this.configuration.forAccount?.(async (previous, replacement, rotationSignal) => {
          rotationSignal.throwIfAborted();
          if (!actor.current() || tested.provider === 'imap' || tested.refreshToken !== previous.refreshToken ||
            replacement.provider !== tested.provider || replacement.subject !== tested.subject ||
            replacement.address !== tested.address) throw changed();
          tested = replacement;
        });
        if (!mailbox) throw unavailable();
        await mailbox.test(candidate, testSignal);
        return tested;
      },
      ...(row.account ? { reconnect: { accountId: row.account.id, reference: row.account.credential_ref } } : {}),
    });
    return this.handle(actor, 'POST', 'connect', { testId: tested.testId });
  }

  private async projection(actor: Actor, account: Account, row: Item) {
    const present = this.displays.get(row.id);
    const entry = present ?? await this.configuration.projections?.get(account.id, row.id);
    this.assert(actor);
    if (!this.current(account) || !entry || entry.accountId !== account.id || row.expires_at <= this.now()) return;
    if (!present) this.displays.set(row.id, entry);
    entry.expires = row.expires_at;
    return entry;
  }

  private async items(actor: Actor, account: Account, stage: 'preview' | 'live') {
    const now = this.now();
    if (stage === 'preview' && (account.preview_expires_at ?? 0) <= now) return [];
    if (!await this.credential(account) || !this.current(account)) return [];
    const rows = stage === 'preview' ? this.database.readAll<Item>(
      'SELECT id, feedback, alert_pending, alert_expires_at, expires_at FROM email_signal_item WHERE account_id=? AND preview_ref=? AND expires_at>? ORDER BY rowid LIMIT 8192',
      account.id, account.preview_ref, now,
    ) : this.database.readAll<Item>(
      "SELECT id, feedback, alert_pending, alert_expires_at, expires_at FROM email_signal_item WHERE account_id=? AND stage='live' AND expires_at>? ORDER BY rowid LIMIT 8192",
      account.id, now,
    );
    const visible = [];
    for (const row of rows) {
      const entry = await this.projection(actor, account, row);
      if (!entry) continue;
      visible.push({ id: row.id, accountId: account.id, accountLabel: entry.accountLabel, sender: entry.sender,
        subject: entry.subject, receivedAt: entry.receivedAt, classification: entry.triage.classification,
        why: entry.triage.why ?? (entry.triage.classification === 'no_signal' ? 'No action identified in the excerpt' : 'Personal action may be needed'),
        ...(entry.triage.coverage?.partial?{coverage:entry.triage.coverage}:{}),
        deadline: entry.triage.deadline,
        deadlinePending: entry.triage.deadline !== null && Date.parse(entry.triage.deadline) > this.now(),
        feedback: row.feedback,
        alert: stage === 'live' && !entry.triage.coverage?.partial && !!account.urgent && !!account.quality_reviewed && !!row.alert_pending &&
          (row.alert_expires_at ?? 0) > this.now() && actor.deliver() });
    }
    return visible;
  }

  private retire(id: string, removeDisplay = true) {
    this.claims.get(id)?.abort();
    for (const operation of this.originals.values()) if (operation.accountId === id) operation.controller.abort();
    this.preview.delete(id);
    this.previewEvidence.delete(id);
    this.due.delete(id);
    this.failures.delete(id);
    if (removeDisplay) {
      for (const [ref, display] of this.displays) if (display.accountId === id) this.displays.delete(ref);
    }
  }

  private removeProjections(accountId: string, stage?: 'preview' | 'live') {
    const rows = this.database.readAll<{ id: string }>(
      'SELECT id FROM email_signal_item WHERE account_id=?' + (stage ? ' AND stage=?' : ''),
      ...[accountId, ...(stage ? [stage] : [])],
    );
    for (const row of rows) {
      this.displays.delete(row.id);
      void this.configuration.projections?.remove(accountId, row.id).catch(() => {});
    }
  }

  private async manage(actor: Actor, account: Account, body: Record<string, unknown>) {
    if (body.revision !== account.revision) throw changed();
    const action = body.action;
    const now = this.now();
    const previewCurrent = !!account.preview_complete && (account.preview_expires_at ?? 0) > now;
    const refresh = randomUUID();
    const releaseAlerts = () => this.database.transaction(tx => tx.run(
      'UPDATE email_signal_item SET alert_pending=0 WHERE account_id=?', account.id,
    ));
    const update = (sql: string, ...values: unknown[]) => {
      this.database.transaction(tx => tx.run(
        'UPDATE email_signal_account SET revision=?, ' + sql + ' WHERE id=? AND revision=?',
        refresh, ...values, account.id, account.revision,
      ));
      this.claims.get(account.id)?.abort();
      this.due.delete(account.id);
    };
    switch (action) {
      case 'disconnect':
        this.retire(account.id);
        this.removeProjections(account.id);
        this.database.transaction(tx => tx.run('DELETE FROM email_signal_account WHERE id=? AND revision=?', account.id, account.revision));
        await this.configuration.vault.revoke({ ownerId: actor.ownerId, accountId: account.id }, account.credential_ref);
        return { disconnected: true };
      case 'preview':
        if (account.paused || account.error === 'reconnect' || this.preview.has(account.id)) throw changed();
        this.retire(account.id, false);
        this.removeProjections(account.id, 'preview');
        this.database.transaction(tx => {
          const previous = tx.all<{ id: string }>("SELECT id FROM email_signal_item WHERE account_id=? AND stage='preview'", account.id);
          tx.run("DELETE FROM email_signal_item WHERE account_id=? AND stage='preview'", account.id);
          tx.run(`UPDATE email_signal_account SET revision=?, preview_cursor=NULL, preview_complete=0, preview_until=?,
            preview_expires_at=?, preview_ref=?, preview_scanned=0, preview_unresolved=0, preview_legitimate=NULL, preview_missed=NULL WHERE id=?`,
            refresh, now, now + DAY, randomUUID(), account.id);
          for (const { id } of previous) this.displays.delete(id);
        });
        this.preview.set(account.id, actor);
        break;
      case 'enableBriefing':
        if (account.briefing) break;
        if (!previewCurrent || account.paused || !account.preview_cursor || account.error === 'reconnect') throw changed();
        this.retire(account.id, false);
        this.database.transaction(tx => {
          tx.run("UPDATE email_signal_item SET stage='live', expires_at=? WHERE account_id=? AND stage='preview'",
            (account.preview_until ?? now) + 30 * DAY, account.id);
          tx.run(`UPDATE email_signal_account SET revision=?, briefing=1, catching_up=1, live_cursor=preview_cursor,
            preview_cursor=NULL, error=NULL WHERE id=?`, refresh, account.id);
        });
        for (const entry of this.displays.values()) if (entry.accountId === account.id) entry.expires = (account.preview_until ?? now) + 30 * DAY;
        break;
      case 'reviewQuality': {
        if (!this.quality(account) || account.preview_unresolved) throw changed();
        const review = await this.readPreview(actor, account, undefined);
        if (review.status !== 'complete' || review.unresolved !== 0 || !this.current(account)) throw changed();
        update('quality_reviewed=1, quality_ref=?', account.preview_ref);
        break;
      }
      case 'enableUrgent':
        if (!account.briefing || !account.quality_reviewed || account.paused || account.error ||
          account.quality_ref !== account.preview_ref || account.preview_unresolved || !this.quality(account)) throw changed();
        update('urgent=1');
        break;
      case 'disableUrgent':
        update('urgent=0');
        releaseAlerts();
        break;
      case 'pause':
        this.retire(account.id, false);
        update('paused=1, catching_up=1');
        releaseAlerts();
        break;
      case 'disableBriefing':
        this.retire(account.id);
        this.removeProjections(account.id);
        this.database.transaction(tx => {
          tx.run('DELETE FROM email_signal_item WHERE account_id=?', account.id);
          tx.run(`UPDATE email_signal_account SET revision=?, paused=?, briefing=0, urgent=0, quality_reviewed=0,
            preview_until=NULL, preview_expires_at=NULL, preview_cursor=NULL, preview_ref=NULL, preview_scanned=0, preview_complete=0,
            live_cursor=NULL, catching_up=1 WHERE id=?`, refresh, 0, account.id);
        });
        break;
      case 'resume':
        update('paused=0');
        break;
      default:
        throw invalid();
    }
    return { account: await this.metadata(actor, this.getAccount(actor, account.id)) };
  }

  private tick() {
    for (const operation of this.originals.values()) if (!operation.current()) operation.controller.abort();
    if (!this.enabled()) {
      for (const id of this.claims.keys()) this.retire(id);
      this.preview.clear();
      this.previewEvidence.clear();
      this.oauth.clear();
      this.displays.clear();
      return;
    }
    const now = this.now();
    const scheduling = this.schedulerNow();
    for (const [state, attempt] of this.oauth) if (attempt.expires <= now) this.oauth.delete(state);
    for (const [id, display] of this.displays) if (display.expires <= now) this.displays.delete(id);
    if (this.nextCleanupAt <= now) {
      this.nextCleanupAt = now + 60_000;
      const expired = this.database.transaction(tx => {
        const rows = tx.all<{ id: string; account_id: string }>(
          'SELECT id, account_id FROM email_signal_item WHERE expires_at>0 AND expires_at<=? LIMIT 256', now,
        );
        for (const { id } of rows) tx.run(
          'UPDATE email_signal_item SET expires_at=0, feedback=NULL, alert_pending=0, alert_expires_at=NULL WHERE id=?', id,
        );
        return rows;
      });
      for (const row of expired) void this.configuration.projections?.remove(row.account_id, row.id).catch(() => {});
    }
    if (this.claims.size >= 2) return;
    const accounts = this.database.readAll<Account>(
      'SELECT * FROM email_signal_account WHERE paused=0 AND (briefing=1 OR preview_expires_at>?) ORDER BY id', now,
    );
    for (const account of accounts) {
      if (this.configuration.grantCurrent(this.scope(account))) continue;
      this.retire(account.id);
      this.removeProjections(account.id);
      this.database.transaction(tx => {
        tx.run('DELETE FROM email_signal_item WHERE account_id=?', account.id);
        tx.run(`UPDATE email_signal_account SET revision=?, error='reconnect', briefing=0, urgent=0, paused=1,
          quality_reviewed=0, preview_complete=0, preview_expires_at=NULL, preview_until=NULL,
          preview_cursor=NULL, preview_ref=NULL, preview_scanned=0, live_cursor=NULL, catching_up=1 WHERE id=? AND revision=?`,
          randomUUID(), account.id, account.revision);
      });
      void this.configuration.vault.revoke({ ownerId: account.owner_id, accountId: account.id }, account.credential_ref).catch(() => {});
    }
    const exactReaders = new Set([...this.originals.values()].map(operation => operation.accountId));
    const next = accounts.filter(account => !this.claims.has(account.id) && !exactReaders.has(account.id) && (this.due.get(account.id) ?? 0) <= scheduling &&
      (account.briefing || this.preview.has(account.id))).sort((a, b) =>
      (this.due.get(a.id) ?? 0) - (this.due.get(b.id) ?? 0),
    ).at(0);
    if (!next) return;
    const preview = this.preview.get(next.id);
    if (preview && (!preview.current() || preview.signal.aborted || (next.preview_expires_at ?? 0) <= now)) {
      this.preview.delete(next.id);
      this.previewEvidence.delete(next.id);
      return;
    }
    if (!this.current(next) || next.error === 'reconnect' || next.error === 'stale_generation' && !preview) {
      this.due.set(next.id, scheduling + 30_000);
      return;
    }
    const controller = new AbortController();
    this.claims.set(next.id, controller);
    this.due.set(next.id, scheduling + 1_000);
    void this.scan(next, controller.signal, preview).catch(() => {
      // There is no exception payload or message content in recurring diagnostics.
    }).finally(() => {
      if (this.claims.get(next.id) === controller) this.claims.delete(next.id);
    });
  }

  private async scan(account: Account, signal: AbortSignal, actor?: Actor) {
    const now = this.now();
    const stage = actor ? 'preview' : 'live';
    const current = () => !signal.aborted && this.current(account) &&
      (!actor || (!actor.signal.aborted && actor.current()));
    if (actor) signal = AbortSignal.any([signal, actor.signal]);
    const until = stage === 'preview' ? account.preview_until : now;
    if (until === null) return;
    try {
      const credential = await this.credential(account);
      if (!current()) return;
      if (!credential) throw new EmailSignalError(409, 'reconnect');
      const classifier = this.configuration.prepareClassifier(account.id);
      if (!classifier || !classifier.current()) throw new EmailSignalError(503, 'unavailable');
      const publishCurrent = () => current() && classifier.current();
      const grant = this.grant(account, stage);
      const result = await processEmailPage({
        mailbox: this.transport(account, current), credential, cursor: actor ? account.preview_cursor : account.live_cursor,
        mode: actor ? 'preview' : 'incremental', since: instant(until - 30 * DAY), until: instant(until), signal, current: publishCurrent,
        seen: location => this.pages.seen(grant, location),
        classify: (message, workSignal) => classifier.classify({
          text: message.text, receivedAt: message.receivedAt, signal: workSignal, current: publishCurrent,
        }),
        commit: async page => {
          if (this.displays.size + page.entries.length > 8192) throw new EmailSignalError(503, 'unavailable');
          const ids = page.entries.map(() => randomUUID());
          const staged = new Map<string, EmailDisplayProjection>();
          const previewRef = actor ? account.preview_ref : null;
          const evidence = previewRef && this.configuration.quality ? [
            ...(this.previewEvidence.get(account.id) ?? []),
            ...page.entries.map(entry => 'message' in entry ? {
              location: entry.message.location, result: entry.triage, truncated: entry.message.text.length > EMAIL_EXCERPT_LIMIT,
            } : { location: entry.location }),
          ] : [];
          const quality = previewRef && page.complete ? validateEmailPreviewQuality(this.configuration.quality?.({
            accountId: account.id, previewRef, observations: evidence,
            ...(credential.provider === 'imap' ? { imapHost: credential.host } : {}),
          }), previewRef, account.preview_scanned + page.entries.length) : undefined;
          let committed = false;
          try {
            for (const [index, entry] of page.entries.entries()) {
              if (!('message' in entry)) continue;
              const { location, sender, subject, receivedAt } = entry.message;
              const projection = { accountId: account.id, accountLabel: credential.address, location,
                sender, subject, receivedAt, triage: entry.triage,
                ...(entry.triage.coverage?.partial?{sourceDigest:mailSourceDigest(entry.message.text)}:{}),
                expires: actor ? account.preview_expires_at! : now + 30 * DAY };
              const id = ids[index]!;
              staged.set(id, projection);
              await this.configuration.projections?.put(account.id, id, projection);
              if (!publishCurrent()) return false;
            }
            committed = publishCurrent() && !!this.pages.commit(grant, page, this.now(),
              this.configuration.alertsAllowed?.() === true && !!account.quality_reviewed, ids, quality);
            if (!committed) return false;
          } finally {
            if (!committed) await Promise.allSettled([...staged.keys()].map(id =>
              this.configuration.projections?.remove(account.id, id),
            ));
          }
          for (const [id, projection] of staged) this.displays.set(id, projection);
          if (actor && page.complete) {
            this.preview.delete(account.id);
            this.previewEvidence.delete(account.id);
          } else if (actor && evidence.length) this.previewEvidence.set(account.id, evidence);
          this.due.set(account.id, this.schedulerNow() + (page.complete ? 15_000 : 500));
          return true;
        },
      });
      if (result === 'deferred') throw new EmailSignalError(503, 'retryable');
      if (result === 'committed') this.failures.delete(account.id);
    } catch (error) {
      if (!current()) return;
      const reported = error && typeof error === 'object' && 'code' in error ? error.code : null;
      const code = reported === 'reconnect' || reported === 'stale_generation' || reported === 'unavailable' ? reported : 'retryable';
      const failure = Math.min(6, (this.failures.get(account.id) ?? 0) + 1);
      if (code === 'stale_generation' || code === 'reconnect') {
        this.retire(account.id);
        this.removeProjections(account.id);
        this.database.transaction(tx => {
          tx.run('DELETE FROM email_signal_item WHERE account_id=?', account.id);
          tx.run(`UPDATE email_signal_account SET revision=?, error=?, last_attempt_at=?, briefing=0, urgent=0,
              quality_reviewed=0, catching_up=1, preview_expires_at=NULL, preview_until=NULL, preview_cursor=NULL, preview_ref=NULL, preview_scanned=0,
              live_cursor=NULL, preview_complete=0 WHERE id=?`,
            randomUUID(), code, now, account.id);
        });
      } else {
        this.failures.set(account.id, failure);
        this.due.set(account.id, this.schedulerNow() + 1_000 * 2 ** failure);
        if (actor && failure >= 6) {
          this.preview.delete(account.id);
          this.previewEvidence.delete(account.id);
        }
        this.database.transaction(tx => tx.run('UPDATE email_signal_account SET error=?, last_attempt_at=? WHERE id=? AND revision=?',
          code, now, account.id, account.revision));
      }
    }
  }
}
