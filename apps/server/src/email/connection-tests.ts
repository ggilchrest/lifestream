import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import type { EmailCredential, MailboxReader } from './contract.ts';
import type { EmailCredentialVault } from './credential-vault.ts';

export type EmailOwnerScope = {
  ownerId: string;
  assistantId: string;
  relationshipId: string;
  sessionId: string;
};
type Attempt = {
  owner: EmailOwnerScope;
  accountId: string;
  priorReference: string | null;
  sealed: Buffer;
  expiresAt: number;
};

/** Handles are short-lived, single-use and addressed to the exact authorizing session. */
export class EmailConnectionTests {
  private readonly attempts = new Map<string, Attempt>();
  private readonly pendingKey = randomBytes(32);
  private closed = false;
  private testing = 0;
  private readonly stop = new AbortController();
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(
    private readonly mailbox: Pick<MailboxReader, 'test'>,
    private readonly vault: EmailCredentialVault,
    private readonly now: () => number = Date.now,
  ) {
    this.timer = setInterval(() => this.expire(), 30_000);
    this.timer.unref();
  }

  async test(input: {
    owner: EmailOwnerScope;
    credential: EmailCredential;
    reconnect?: { accountId: string; reference: string };
    current: () => boolean;
    signal: AbortSignal;
    verify?: (credential: EmailCredential, signal: AbortSignal) => Promise<EmailCredential>;
  }) {
    this.expire();
    if (this.closed || !input.current() || this.attempts.size + this.testing >= 32) throw Error('email_test_unavailable');
    const signal = AbortSignal.any([input.signal, this.stop.signal, AbortSignal.timeout(15_000)]);
    const testId = randomUUID();
    this.testing++;
    try {
      signal.throwIfAborted();
      let credential = input.credential;
      if (input.verify) credential = await input.verify(credential, signal);
      else await this.mailbox.test(credential, signal);
      signal.throwIfAborted();
      if (!input.current()) throw Error('email_test_unavailable');
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', this.pendingKey, iv);
      cipher.setAAD(Buffer.from(testId));
      const ciphertext = Buffer.concat([cipher.update(JSON.stringify(credential), 'utf8'), cipher.final()]);
      this.attempts.set(testId, {
        owner: { ownerId: input.owner.ownerId, assistantId: input.owner.assistantId,
          relationshipId: input.owner.relationshipId, sessionId: input.owner.sessionId },
        accountId: input.reconnect?.accountId ?? randomUUID(),
        priorReference: input.reconnect?.reference ?? null,
        sealed: Buffer.concat([iv, cipher.getAuthTag(), ciphertext]), expiresAt: this.now() + 120_000,
      });
      return { testId, provider: credential.provider, address: credential.address, label: credential.address };
    } finally {
      this.testing--;
    }
  }

  async consume(testId: string, owner: EmailOwnerScope, current: () => boolean, commit: (input: {
    accountId: string; priorReference: string | null; reference: string; credential: EmailCredential;
  }) => boolean) {
    this.expire();
    const attempt = this.attempts.get(testId);
    if (this.closed || !current() || !attempt ||
      attempt.owner.ownerId !== owner.ownerId || attempt.owner.assistantId !== owner.assistantId ||
      attempt.owner.relationshipId !== owner.relationshipId || attempt.owner.sessionId !== owner.sessionId) {
      throw Error('email_test_unavailable');
    }
    this.attempts.delete(testId);
    const scope = { ownerId: owner.ownerId, accountId: attempt.accountId };
    try {
      const bytes = attempt.sealed;
      const decipher = createDecipheriv('aes-256-gcm', this.pendingKey, bytes.subarray(0, 12));
      decipher.setAAD(Buffer.from(testId));
      decipher.setAuthTag(bytes.subarray(12, 28));
      const credential = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')) as EmailCredential;
      const reference = await this.vault.stage(scope, credential);
      let committed = false;
      try {
        committed = !this.closed && current() && this.now() < attempt.expiresAt &&
          commit({ accountId: scope.accountId, priorReference: attempt.priorReference, reference, credential });
        if (!committed) throw Error('email_connection_conflict');
      } finally {
        if (!committed) await this.vault.revoke(scope, reference);
      }
      if (attempt.priorReference) await this.vault.revoke(scope, attempt.priorReference);
    } finally {
      attempt.sealed.fill(0);
    }
  }

  close() {
    this.closed = true;
    this.stop.abort();
    clearInterval(this.timer);
    this.expire();
    this.pendingKey.fill(0);
  }

  private expire() {
    for (const [testId, attempt] of this.attempts) {
      if (!this.closed && this.now() < attempt.expiresAt) continue;
      this.attempts.delete(testId);
      attempt.sealed.fill(0);
    }
  }
}
