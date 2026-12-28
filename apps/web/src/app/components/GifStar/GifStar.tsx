import { StarIcon } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import type { GifFavourite, WizardClient } from '@wizardchat/core';
import { Tooltip } from '@/app/components/Tooltip';
import { useCoarsePointer } from '@/app/hooks/useCoarsePointer';
import { GIF_FAVOURITES_CAP, useGifFavourites } from '@/app/hooks/useGifFavourites';
import * as css from './GifStar.css';

export function GifStar({ client, gif }: { client: WizardClient; gif: GifFavourite }) {
  const { t } = useTranslation();
  const coarse = useCoarsePointer();
  const { favourites, isFavourite, toggleFavourite } = useGifFavourites(client);
  const fav = isFavourite(gif.url);
  const full = !fav && favourites.length >= GIF_FAVOURITES_CAP;
  const label = fav
    ? t('room.removeFavourite')
    : full
      ? t('composer.favouritesFull')
      : t('room.addFavourite');
  return (
    <Tooltip content={label} placement="top">
      <button
        type="button"
        className={css.star}
        data-active={fav}
        data-coarse={coarse}
        aria-disabled={full}
        onClick={(e) => {
          e.stopPropagation();
          if (!full) toggleFavourite(gif);
        }}
        aria-label={label}
      >
        <StarIcon size={16} weight={fav ? 'fill' : 'regular'} />
      </button>
    </Tooltip>
  );
}
