import { lstatSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

const restoreMarker = 'restore-quarantine.json';

export function restoreQuarantineMarkerPath(databasePath: string): string {
  return join(dirname(databasePath), restoreMarker);
}

/** Read-only preflight for trusted in-process composition before starting collaborators. */
export function readRestoreQuarantine(databasePath: string): boolean {
  if (databasePath === ':memory:') return false;
  if (!databasePath || !statSync(dirname(databasePath)).isDirectory()) {
    throw new Error('Lifestream restore custody must be an accessible directory');
  }
  return lstatSync(restoreQuarantineMarkerPath(databasePath), { throwIfNoEntry: false }) !== undefined;
}
