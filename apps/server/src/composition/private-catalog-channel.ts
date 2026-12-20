import { lstatSync, realpathSync } from 'node:fs';
import { createConnection, type Socket } from 'node:net';
import { dirname, normalize } from 'node:path';

export function privateCatalogConnector(path: string | undefined): (() => Socket) | undefined {
  if (process.platform !== 'linux' || !path || !path.startsWith('/') || normalize(path) !== path ||
      Buffer.byteLength(path) >= 108 || path.includes('\0')) return undefined;
  const directory = dirname(path);
  return () => {
    const owner = process.geteuid?.();
    const parent = lstatSync(directory);
    const endpoint = lstatSync(path);
    if (owner === undefined || realpathSync(directory) !== directory || !parent.isDirectory() ||
        parent.uid !== owner || (parent.mode & 0o077) !== 0 || !endpoint.isSocket() ||
        endpoint.uid !== owner || (endpoint.mode & 0o777) !== 0o600) {
      throw new Error('Private catalog socket custody unavailable');
    }
    // The proposal adapter owns the AbortSignal, deadline and resulting socket.
    return createConnection({path});
  };
}
