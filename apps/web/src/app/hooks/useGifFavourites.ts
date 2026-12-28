import { useCallback } from 'react';
import { useAtomValue } from 'jotai';
import type { GifFavourite, WizardClient } from '@wizardchat/core';
import { gifFavouritesAtom } from '@/app/data/atoms';

export const GIF_FAVOURITES_CAP = 50;

export function useGifFavourites(client: WizardClient | null | undefined): {
  favourites: GifFavourite[];
  isFavourite: (url: string) => boolean;
  toggleFavourite: (gif: GifFavourite) => void;
} {
  const favourites = useAtomValue(gifFavouritesAtom);

  const isFavourite = useCallback(
    (url: string) => favourites.some((gif) => gif.url === url),
    [favourites]
  );

  const toggleFavourite = useCallback(
    (gif: GifFavourite) => {
      client?.setGifFavourites([gif], !isFavourite(gif.url)).catch(() => {});
    },
    [client, isFavourite]
  );

  return { favourites, isFavourite, toggleFavourite };
}
