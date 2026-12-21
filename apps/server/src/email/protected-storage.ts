import { spawn } from 'node:child_process';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, open, readFile, readdir, realpath, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { EmailCredential } from './contract.ts';
import type { CredentialScope, EmailCredentialVault } from './credential-vault.ts';

export interface EmailProjectionStorage<T> {
  put(accountId: string, id: string, projection: T): Promise<void>;
  get(accountId: string, id: string): Promise<T | undefined>;
  remove(accountId: string, id: string): Promise<void>;
}

export type EmailKeyProtection = { wrap(key: Buffer): Promise<Buffer>; unwrap(wrapped: Buffer): Promise<Buffer> };

const dpapi = (operation: 'Protect' | 'Unprotect', data: Buffer): Promise<Buffer> => {
  if (process.platform !== 'win32') return Promise.reject(Error('email_key_protection_unavailable'));
  const script = [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.Security',
    '$inputBytes = [Convert]::FromBase64String([Console]::In.ReadToEnd())',
    `$outputBytes = [Security.Cryptography.ProtectedData]::${operation}($inputBytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)`,
    '[Console]::Out.Write([Convert]::ToBase64String($outputBytes))',
  ].join('\n');
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((accept, reject) => {
    const child = spawn(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
        windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], signal: AbortSignal.timeout(10_000),
      });
    let output = '';
    child.stdout.setEncoding('ascii');
    child.stdout.on('data', chunk => {
      output += chunk;
      if (output.length > 8192) child.kill();
    });
    child.stdin.on('error', () => reject(Error('email_key_protection_unavailable')));
    child.on('error', () => reject(Error('email_key_protection_unavailable')));
    child.on('close', code => {
      if (code || !/^[A-Za-z0-9+/]+={0,2}$/u.test(output)) reject(Error('email_key_protection_unavailable'));
      else accept(Buffer.from(output, 'base64'));
    });
    child.stdin.end(data.toString('base64'));
  });
};

/** Windows service-user key custody. Use a separate OS user for a distinct
 * installation and retain the wrapped key only in the detached store. */
export const windowsEmailKeyProtection: EmailKeyProtection = {
  wrap: key => dpapi('Protect', key),
  unwrap: wrapped => dpapi('Unprotect', wrapped),
};

const within = (parent: string, child: string) => {
  const path = relative(parent, child);
  return !path || (!path.startsWith('..' + sep) && path !== '..' && !isAbsolute(path));
};
const missing = (error: unknown) => (error as NodeJS.ErrnoException)?.code === 'ENOENT';

async function writeNew(path: string, contents: Buffer) {
  const file = await open(path, 'wx', 0o600);
  try {
    await file.writeFile(contents);
    await file.sync();
  } finally {
    await file.close();
  }
}

export async function openEmailProtectedStorage<T>(input: {
  directory: string;
  excludedRoots: readonly string[];
  protection: EmailKeyProtection;
  initialize: boolean;
}): Promise<{ vault: EmailCredentialVault; projections: EmailProjectionStorage<T> }> {
  if (!isAbsolute(input.directory) || input.excludedRoots.length === 0) throw Error('email_storage_boundary');
  const target = resolve(input.directory);
  const roots = await Promise.all(input.excludedRoots.map(path => realpath(path)));
  if (roots.some(path => within(path, target) || within(target, path))) throw Error('email_storage_boundary');
  if (input.initialize) await mkdir(target, { mode: 0o700 });
  const directory = await realpath(target);
  if (directory !== target || roots.some(path => within(path, directory) || within(directory, path))) {
    throw Error('email_storage_boundary');
  }
  for (let parent = directory; ; parent = dirname(parent)) {
    const git = await lstat(join(parent, '.git')).catch(error => {
      if (!missing(error)) throw error;
    });
    if (git) throw Error('email_storage_boundary');
    if (parent === dirname(parent)) break;
  }
  if (process.platform !== 'win32') await chmod(directory, 0o700);
  const keyPath = join(directory, 'wrapped-key');
  if (input.initialize) await writeNew(keyPath, await input.protection.wrap(randomBytes(32)));
  if (!(await lstat(keyPath)).isFile()) throw Error('email_key_protection_unavailable');
  const key = await input.protection.unwrap(await readFile(keyPath));
  if (key.byteLength !== 32) throw Error('email_key_protection_unavailable');
  for (const name of await readdir(directory)) {
    if (!/^test-[a-f0-9]{64}$/u.test(name)) continue;
    const file = join(directory, name);
    const info = await lstat(file).catch(error => { if (!missing(error)) throw error; });
    if (info?.isFile()) {
      await unlink(file).catch(error => { if (!missing(error)) throw error; });
    }
  }

  const slot = (parts: string[]) => {
    const binding = Buffer.from(JSON.stringify(parts));
    return { binding, file: join(directory, createHash('sha256').update(binding).digest('hex')) };
  };
  const put = async (parts: string[], value: unknown) => {
    const { binding, file } = slot(parts);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(binding);
    const data = Buffer.from(JSON.stringify(value));
    if (data.byteLength > 32_768) throw Error('email_storage_limit');
    const ciphertext = Buffer.concat([cipher.update(data), cipher.final()]);
    await writeNew(file, Buffer.concat([iv, cipher.getAuthTag(), ciphertext]));
  };
  const get = async <V>(parts: string[]): Promise<V | undefined> => {
    const { binding, file } = slot(parts);
    let bytes: Buffer;
    try {
      const metadata = await lstat(file);
      if (!metadata.isFile() || metadata.size < 29 || metadata.size > 32_796) throw Error('email_storage_invalid');
      bytes = await readFile(file);
    } catch (error) {
      if (missing(error)) return undefined;
      throw error;
    }
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    decipher.setAAD(binding);
    decipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')) as V;
  };
  const remove = (parts: string[]) => unlink(slot(parts).file).catch(error => {
    if (!missing(error)) throw error;
  });
  const credentialSlot = (scope: CredentialScope, reference: string) => ['credential', scope.ownerId, scope.accountId, reference];
  const projectionSlot = (accountId: string, id: string) => ['projection', accountId, id];
  return {
    vault: {
      load: (scope, reference) => get<EmailCredential>(credentialSlot(scope, reference)),
      async stage(scope, credential) {
        const reference = randomUUID();
        await put(credentialSlot(scope, reference), credential);
        return reference;
      },
      revoke: (scope, reference) => remove(credentialSlot(scope, reference)),
    },
    projections: {
      put: (accountId, id, projection) => put(projectionSlot(accountId, id), projection),
      get: (accountId, id) => get<T>(projectionSlot(accountId, id)),
      remove: (accountId, id) => remove(projectionSlot(accountId, id)),
    },
  };
}
