import { useState, useCallback, useEffect } from 'react';
import type { WizardClient as MatrixClient } from '@wizardchat/core';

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
  const [recent, setRecent] = useState<RecentEmojiEntry[]>([]);

  useEffect(() => {
    setRecent([]);
    if (!client) return undefined;
    const subscription = client.watchRecentEmoji((list) =>
      setRecent(
        list.map(({ emoji, label, url, total }) => ({
          emoji,
          label: label ?? emoji,
          ...(url ? { url } : {}),
          ...(total ? { total } : {}),
        }))
      )
    );
    return () => subscription.cancel();
  }, [client]);

  const saveRecent = useCallback(
    (emoji: string, label: string, url?: string) => {
      client?.recordEmojiUsed(emoji, label, url ?? null).catch(() => {});
    },
    [client]
  );

  return { recent, saveRecent };
}
