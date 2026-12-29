import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const suites = {
  server: [
    'apps/server/test/email-signal-components.test.ts',
    'apps/server/test/email-coverage.test.mjs',
    'apps/server/test/email-signal-http.test.ts',
    'apps/server/test/email-imap-provider.test.ts',
    'apps/server/test/email-oauth-provider.test.ts',
  ],
  browser: [
    'apps/control-web/test/email-settings.test.mjs',
    'apps/daily-web/test/email-signal-browser.test.mjs',
    'apps/server/test/email-signal-browser.test.mjs',
  ],
  phone: ['apps/ios/test/email-signal-client.test.mjs', 'apps/ios/test/message-reactions.test.mjs'],
};
const key = process.argv[2] ?? 'server';
if (!Object.hasOwn(suites, key)) throw Error('Choose server, browser or phone.');
if (key !== 'server' && !process.env.PLAYWRIGHT_MODULE) throw Error('Set PLAYWRIGHT_MODULE for browser-backed checks.');
const result = spawnSync(process.execPath, [
  '--experimental-transform-types', '--test', '--test-concurrency=1', ...suites[key],
], { cwd: fileURLToPath(new URL('../', import.meta.url)), stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
