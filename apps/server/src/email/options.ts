import type { EmailOwnerScope } from './connection-tests.ts';
import type { MailboxProviderFactory, MailboxProviders } from './contract.ts';
import type { EmailCredentialVault } from './credential-vault.ts';
import type { EmailInference, EmailQualityObservation } from './triage.ts';
import type { EmailProjectionStorage } from './protected-storage.ts';
import type { EmailDisplayProjection } from './service.ts';
import type { EmailInferenceQualification, EmailInferenceSelection } from './inference-qualification.ts';

export type EmailSignalOptions = {
  enabled: () => boolean;
  owner: Omit<EmailOwnerScope, 'sessionId'>;
  mailbox: MailboxProviders;
  forAccount?: MailboxProviderFactory;
  vault: EmailCredentialVault;
  projections?: EmailProjectionStorage<EmailDisplayProjection>;
  timeZone: string;
  syntheticInference?: EmailInference;
  nativeInferenceInstance?: (instance: EmailInferenceSelection['instance']) => string | null;
  inferenceQualificationFor?: (selection: EmailInferenceSelection) => EmailInferenceQualification | null;
  quality?: (input: {
    accountId: string; previewRef: string; imapHost?: string; observations: readonly EmailQualityObservation[];
  }) => { previewRef: string; missed: number; legitimate: number } | undefined;
  alertsAllowed?: () => boolean;
  now?: () => number;
  schedulerNow?: () => number;
};
