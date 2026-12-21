import { randomUUID } from 'node:crypto';
import type { EmailCredential } from './contract.ts';

export type CredentialScope = { ownerId: string; accountId: string };

export interface EmailCredentialVault {
  load(scope: CredentialScope, reference: string): Promise<EmailCredential | undefined>;
  stage(scope: CredentialScope, credential: EmailCredential): Promise<string>;
  revoke(scope: CredentialScope, reference: string): Promise<void>;
}

/** Explicit synthetic fixture. Its references become unusable on process exit. */
export class SyntheticEmailCredentialVault implements EmailCredentialVault {
  private readonly entries = new Map<string, Map<string, EmailCredential>>();
  private readonly current = new Map<string, string>();

  private key(scope: CredentialScope) {
    return JSON.stringify([scope.ownerId, scope.accountId]);
  }

  async load(scope: CredentialScope, reference: string) {
    const entry = this.entries.get(this.key(scope))?.get(reference);
    return entry ? structuredClone(entry) : undefined;
  }

  async stage(scope: CredentialScope, credential: EmailCredential) {
    const key = this.key(scope);
    const versions = this.entries.get(key) ?? new Map<string, EmailCredential>();
    const reference = randomUUID();
    versions.set(reference, structuredClone(credential));
    this.entries.set(key, versions);
    return reference;
  }

  async replace(scope: CredentialScope, previous: string | null, credential: EmailCredential) {
    const key = this.key(scope);
    if ((this.current.get(key) ?? null) !== previous) throw Error('credential_conflict');
    const reference = randomUUID();
    const versions = this.entries.get(key) ?? new Map<string, EmailCredential>();
    if (previous) versions.delete(previous);
    versions.set(reference, structuredClone(credential));
    this.entries.set(key, versions);
    this.current.set(key, reference);
    return reference;
  }

  async revoke(scope: CredentialScope, reference: string) {
    const key = this.key(scope);
    const versions = this.entries.get(key);
    versions?.delete(reference);
    if (versions?.size === 0) this.entries.delete(key);
    if (this.current.get(key) === reference) this.current.delete(key);
  }
}
