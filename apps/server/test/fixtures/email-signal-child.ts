import { join } from 'node:path';
import { openEmailProtectedStorage } from '../../dist/email/protected-storage.js';
import type { EmailDisplayProjection } from '../../src/email/service.ts';
import { createEmailDemoApplication } from './email-signal-demo.ts';

if (!process.send) throw Error('This fixture requires its test parent');
process.umask(0o077);
type Start = Pick<Parameters<typeof createEmailDemoApplication>[0],
  'root' | 'owner' | 'port' | 'sessionEnvironmentId' | 'fixtureImap' | 'secondaryImap' | 'oauth'> & { detached: string; key: Buffer; now: number };
let app: ReturnType<typeof createEmailDemoApplication> | undefined;
let now = 0;
let enabled = true;
const shutdown = async () => {
  enabled = false;
  await app?.shutdown();
};
process.once('disconnect', () => { void shutdown(); });
process.on('message', async message => {
  try {
    if (!message || typeof message !== 'object') return;
    if ('stop' in message) {
      await shutdown();
      process.disconnect?.();
      return;
    }
    if ('root' in message && !app) {
      const input = message as Start;
      now = input.now;
      const storage = await openEmailProtectedStorage<EmailDisplayProjection>({
        directory: join(input.detached, 'vault'), excludedRoots: [input.root], initialize: false,
        protection: {
          wrap: async () => { throw Error('fixture must reuse the existing key'); },
          unwrap: async handle => {
            if (handle.toString() !== 'synthetic-key-handle' || !Buffer.isBuffer(input.key)) throw Error('fixture key unavailable');
            return input.key;
          },
        },
      });
      app = createEmailDemoApplication({ ...input, storage, now: () => now, enabled: () => enabled });
      await app.start();
      process.send?.('ready');
      return;
    }
    if ('enabled' in message && typeof message.enabled === 'boolean') enabled = message.enabled;
    if ('now' in message && typeof message.now === 'number') now = message.now;
  } catch {
    process.send?.('failed');
    await shutdown();
    process.disconnect?.();
  }
});
