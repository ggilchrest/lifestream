import { createEmailProviders, type EmailProviderOptions } from './providers/index.ts';
import type { EmailSignalOptions } from './options.ts';
import type { EmailDisplayProjection } from './service.ts';
import { openEmailProtectedStorage, windowsEmailKeyProtection } from './protected-storage.ts';

/** Opt-in composition for an existing local development server. The embedding
 * host supplies its chosen owner, detached directory and allowed destinations. */
export async function createDevelopmentEmailSignal(input: {
  owner: EmailSignalOptions['owner'];
  enabled: EmailSignalOptions['enabled'];
  timeZone: string;
  detachedDirectory: string;
  excludedBackupRoots: readonly string[];
  initializeKey: boolean;
  imapDestinations: NonNullable<EmailProviderOptions['imapDestinations']>;
  oauthClients?: NonNullable<EmailProviderOptions['oauthClients']>;
  quality?: EmailSignalOptions['quality'];
  nativeInferenceInstance?: EmailSignalOptions['nativeInferenceInstance'];
  inferenceQualificationFor?: EmailSignalOptions['inferenceQualificationFor'];
  alertsAllowed?: EmailSignalOptions['alertsAllowed'];
}): Promise<EmailSignalOptions> {
  const protectedStorage = await openEmailProtectedStorage<EmailDisplayProjection>({
    directory: input.detachedDirectory,
    excludedRoots: input.excludedBackupRoots,
    protection: windowsEmailKeyProtection,
    initialize: input.initializeKey,
  });
  const providerOptions: EmailProviderOptions = {
    imapDestinations: input.imapDestinations,
    ...(input.oauthClients ? { oauthClients: input.oauthClients } : {}),
  };
  const forAccount = (rotate: NonNullable<EmailProviderOptions['rotate']>) => createEmailProviders({ ...providerOptions, rotate });
  return {
    ...protectedStorage,
    owner: structuredClone(input.owner),
    enabled: input.enabled,
    timeZone: input.timeZone,
    forAccount,
    mailbox: forAccount(async () => { throw Error('email_rotation_requires_account'); }),
    ...(input.quality ? { quality: input.quality } : {}),
    ...(input.nativeInferenceInstance ? { nativeInferenceInstance: input.nativeInferenceInstance } : {}),
    ...(input.inferenceQualificationFor ? { inferenceQualificationFor: input.inferenceQualificationFor } : {}),
    ...(input.alertsAllowed ? { alertsAllowed: input.alertsAllowed } : {}),
  };
}
