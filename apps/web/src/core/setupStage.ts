import { STORAGE_KEY_SETUP_STAGE } from '@/const/storageKeys';

/**
 * `start`: just signed in. `key`: a recovery key is being made and isn't saved yet.
 * `settings`: encryption is set up, the settings are being chosen.
 */
const STAGES = ['start', 'key', 'settings'] as const;
export type SetupStage = (typeof STAGES)[number];

const storageKey = (userId: string) => `${STORAGE_KEY_SETUP_STAGE}::${userId}`;

export function readSetupStage(userId: string): SetupStage | null {
  const stage = localStorage.getItem(storageKey(userId));
  return STAGES.find((known) => known === stage) ?? null;
}

export function writeSetupStage(userId: string, stage: SetupStage | null): void {
  if (stage) localStorage.setItem(storageKey(userId), stage);
  else localStorage.removeItem(storageKey(userId));
}
