import { useCallback, useEffect, useState } from 'react';
import type { WizardClient } from '@wizardchat/core';

export const GIF_FAVOURITES_CAP = 50;

export function useGifFavourites(client: WizardClient | null | undefined): {
  favourites: string[];
  toggleFavourite: (url: string) => void;
} {
  const [favourites, setFavourites] = useState<string[]>([]);

  useEffect(() => {
    if (!client) return undefined;
    const subscription = client.watchGifFavourites(setFavourites);
    return () => subscription.cancel();
  }, [client]);

  const toggleFavourite = useCallback(
    (url: string) => {
      client?.setGifFavourites([url], !favourites.includes(url)).catch(() => {});
    },
    [client, favourites]
  );

  return { favourites, toggleFavourite };
}
