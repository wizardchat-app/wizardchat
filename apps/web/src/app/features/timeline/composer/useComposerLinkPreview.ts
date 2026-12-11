import { useCallback, useEffect, useState } from 'react';
import { useAtomValue } from 'jotai';
import type { LinkPreviewChoice } from '@wizardchat/core';
import { linkPreviewsAtom } from '@/app/store/atoms';
import { useRoom } from '@/app/data';
import { extractFirstUrl } from '@/util/extractFirstUrl';
import { attachesLinkPreviews } from '@/util/linkPreviewSource';

const SHOW_DELAY_MS = 600;

export interface ComposerLinkPreview {
  /** The link whose preview card the composer shows */
  url: string | null;
  dismiss: () => void;
  choiceFor: (body: string) => LinkPreviewChoice | null;
  reset: () => void;
}

export function useComposerLinkPreview(
  text: string,
  roomId: string,
  enabled: boolean
): ComposerLinkPreview {
  const setting = useAtomValue(linkPreviewsAtom);
  const room = useRoom(roomId);
  const attaches = enabled && attachesLinkPreviews(setting, room?.isEncrypted);
  const typedUrl = attaches ? extractFirstUrl(text) : null;
  const [shownUrl, setShownUrl] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);

  useEffect(() => {
    const id = setTimeout(() => setShownUrl(typedUrl), typedUrl ? SHOW_DELAY_MS : 0);
    return () => clearTimeout(id);
  }, [typedUrl]);

  const choiceFor = useCallback(
    (body: string): LinkPreviewChoice | null => {
      if (!attaches) return null;
      const url = extractFirstUrl(body);
      if (!url) return null;
      return url === dismissed ? { type: 'hide' } : { type: 'attach', url };
    },
    [attaches, dismissed]
  );

  return {
    url: shownUrl && shownUrl === typedUrl && shownUrl !== dismissed ? shownUrl : null,
    dismiss: useCallback(() => setDismissed(shownUrl), [shownUrl]),
    choiceFor,
    reset: useCallback(() => setDismissed(null), []),
  };
}
