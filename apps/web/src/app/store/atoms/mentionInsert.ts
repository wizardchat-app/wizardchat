import { atom } from 'jotai';

export interface MentionInsert {
  composerKey: string;
  text: string;
  displayName: string;
  userId: string;
}

export const mentionInsertAtom = atom<MentionInsert | null>(null);
