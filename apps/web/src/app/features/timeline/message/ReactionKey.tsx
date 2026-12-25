import { useState } from 'react';
import type { WizardClient } from '@wizardchat/core';
import { AuthMediaImg } from '@/app/components/AuthMediaImg';
import { useImagePacksContext } from '@/app/hooks/useImagePacks';
import * as css from '../Timeline.css';

export function ReactionKey({ client, value }: { client: WizardClient; value: string }) {
  const imagePacks = useImagePacksContext();
  const [failed, setFailed] = useState(false);
  const shortcode = value.replace(/^:/, '').replace(/:$/, '');
  const url = imagePacks.get(shortcode)?.url ?? (value.startsWith('mxc://') ? value : null);

  if (!url || failed) return <>{value}</>;
  return (
    <AuthMediaImg
      client={client}
      mxcUrl={url}
      alt={value}
      className={css.reactionImg}
      onError={() => setFailed(true)}
    />
  );
}
