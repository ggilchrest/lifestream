import {randomUUID} from 'node:crypto';
import {closeSync, constants, fsyncSync, fstatSync, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

export type SharingOptions = {
  stateDirectory: string;
  accountEnabled: (principalId: string) => boolean;
};
type Grant = {principalId: string; id: string; digest: string};
type Policy = {version: 1; owner: string; revision: string; grants: Grant[]};
const uuid = (value: unknown): value is string => typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const maxBytes = 1024 * 1024;
const file = 'presentation-sharing.json';

function check(condition: unknown): asserts condition {
  if (!condition) throw Error('Appearance sharing is unavailable');
}

function validate(policy: Policy, owner: string): void {
  check(policy && Object.keys(policy).sort().join() === 'grants,owner,revision,version' &&
    policy.version === 1 && policy.owner === owner && uuid(policy.revision) && Array.isArray(policy.grants));
  const seen = new Set<string>();
  for (const grant of policy.grants) {
    check(grant && Object.keys(grant).sort().join() === 'digest,id,principalId' &&
      uuid(grant.principalId) && grant.principalId !== owner &&
      typeof grant.id === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(grant.id) && grant.id !== 'neutral' &&
      typeof grant.digest === 'string' && /^[a-f0-9]{64}$/.test(grant.digest));
    const pair = grant.principalId + '/' + grant.id;
    check(!seen.has(pair));
    seen.add(pair);
  }
}

// Keep grants with local account authority, separate from portable presentation
// preferences. A restored preference can never authorize reading package bytes.
export function readSharing(options: SharingOptions, owner: string): Policy {
  const directory = lstatSync(options.stateDirectory);
  check(directory.isDirectory() && (directory.mode & 0o777) === 0o700 &&
    directory.uid === process.geteuid?.() && uuid(owner) && options.accountEnabled(owner));
  let fd: number;
  try {
    fd = openSync(join(options.stateDirectory, file), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return {version: 1, owner, revision: '0', grants: []};
  }
  try {
    const stat = fstatSync(fd);
    check(stat.isFile() && stat.nlink === 1 && stat.uid === directory.uid &&
      (stat.mode & 0o777) === 0o600 && stat.size <= maxBytes);
    const bytes = readFileSync(fd);
    check(bytes.length === stat.size);
    const policy: Policy = JSON.parse(bytes.toString('utf8'));
    validate(policy, owner);
    return policy;
  } finally {
    closeSync(fd);
  }
}

// The local account server is the sole writer. No asynchronous work separates
// the revision check, recipient check and atomic replacement.
export function changeSharing(options: SharingOptions, owner: string, grant: Grant, shared: boolean, expectedRevision: string): void {
  const {principalId, id, digest} = grant;
  check(uuid(principalId) && owner !== principalId && typeof shared === 'boolean' &&
    (expectedRevision === '0' || uuid(expectedRevision)) && options.accountEnabled(principalId));
  const policy = readSharing(options, owner);
  const pair = (item: Grant) => item.principalId === principalId && item.id === id;
  if ((policy.grants.find(pair)?.digest === digest) === shared) return;
  if (expectedRevision !== policy.revision) throw Error('Appearance access changed');
  policy.grants = policy.grants.filter(item => !pair(item));
  if (shared) policy.grants.push(grant);
  policy.revision = randomUUID();
  validate(policy, owner);
  const bytes = Buffer.from(JSON.stringify(policy));
  check(bytes.length <= maxBytes);
  const path = join(options.stateDirectory, file);
  const temporary = path + '.' + policy.revision;
  const fd = openSync(temporary, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, bytes);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temporary, path);
  } catch (error) {
    unlinkSync(temporary);
    throw error;
  }
  const directory = openSync(options.stateDirectory, 'r');
  try { fsyncSync(directory); } finally { closeSync(directory); }
}
