import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { MediaInfo, WizardClient } from '@wizardchat/core';
import { useToast } from '@/app/hooks/useToast';
import { getErrorMessage } from '@/util/error';
import { saveMedia, type SavedFile } from './mediaActions';

/** Says where a file was saved, on desktop: browsers show their downloads themselves */
export function useSavedFileToast() {
  const { t } = useTranslation();
  const toast = useToast();

  return useCallback(
    (saved: SavedFile | null) => {
      const reveal = window.desktopAPI?.revealFile;
      if (!saved?.path || !reveal) return;
      const { path } = saved;
      toast.success(t('timeline.mediaSaved', { name: saved.name }), {
        actionLabel: t('timeline.showInFolder'),
        onClick: () => void reveal(path).catch(() => {}),
      });
    },
    [toast, t]
  );
}

export function useSaveMedia(client: WizardClient) {
  const { t } = useTranslation();
  const toast = useToast();
  const savedToast = useSavedFileToast();

  return useCallback(
    (media: MediaInfo) => {
      saveMedia(client, media)
        .then(savedToast)
        .catch((err) => toast.error(t('common.error', { error: getErrorMessage(err) })));
    },
    [client, savedToast, toast, t]
  );
}
