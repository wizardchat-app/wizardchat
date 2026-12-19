import { useCallback, useMemo } from 'react';
import { useAtomValue } from 'jotai';
import type { WizardClient as MatrixClient } from '@wizardchat/core';
import { recentEmojiAtom } from '@/app/data/atoms';

export interface RecentEmojiEntry {
  emoji: string;
  label: string;
  url?: string;
  total?: number;
}

export function useRecentEmoji(client: MatrixClient | null | undefined): {
  recent: RecentEmojiEntry[];
  saveRecent: (emoji: string, label: string, url?: string) => void;
} {
  const list = useAtomValue(recentEmojiAtom);

  const recent = useMemo<RecentEmojiEntry[]>(
    () =>
      client
        ? list.map(({ emoji, label, url, total }) => ({
            emoji,
            label: label ?? emoji,
            ...(url ? { url } : {}),
            ...(total ? { total } : {}),
          }))
        : [],
    [client, list]
  );

  const saveRecent = useCallback(
    (emoji: string, label: string, url?: string) => {
      client?.recordEmojiUsed(emoji, label, url ?? null).catch(() => {});
    },
    [client]
  );

  return { recent, saveRecent };
}
