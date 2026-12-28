import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DownloadSimpleIcon,
  EyeIcon,
  FileIcon,
  FileTextIcon,
  MusicNoteIcon,
} from '@phosphor-icons/react';
import type { MediaInfo } from '@wizardchat/core';
import { DownloadRing } from '@/app/components/DownloadRing';
import { Tooltip } from '@/app/components/Tooltip';
import { formatFileSize } from '@/util/format';
import { useContextMenuTrigger } from '@/app/hooks/useContextMenuTrigger';
import { ItemActionButtons, actionMenuItems, type ItemAction } from './ItemActions';
import { FilePreviewModal, previewKind } from './FilePreview';
import * as css from '../Timeline.css';

interface FileCardProps {
  media: MediaInfo;
  requestFullRes?: () => Promise<string | null>;
  className?: string;
  note?: ReactNode;
  extraActions?: ItemAction[];
}

export function FileCard({
  media,
  requestFullRes,
  className = css.fileCard,
  note,
  extraActions,
}: FileCardProps) {
  const { t } = useTranslation();
  const [previewOpen, setPreviewOpen] = useState(false);
  const filename = media.filename || 'file';
  const size = typeof media.size === 'number' && media.size >= 0 ? media.size : undefined;
  const kind = previewKind(filename, media.mimetype);
  const TypeIcon = media.mimetype?.startsWith('audio/')
    ? MusicNoteIcon
    : kind
      ? FileTextIcon
      : FileIcon;
  const handleDownload = () => {
    void requestFullRes?.().then((url) => {
      if (!url) return;
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
    });
  };

  const actions: ItemAction[] = [
    ...(kind
      ? [{ label: t('timeline.preview'), Icon: EyeIcon, onClick: () => setPreviewOpen(true) }]
      : []),
    { label: t('common.download'), Icon: DownloadSimpleIcon, onClick: handleDownload },
    ...(extraActions ?? []),
  ];
  const menu = useContextMenuTrigger(() => actionMenuItems(actions));

  return (
    <div className={className} {...(extraActions && menu)}>
      <span className={css.fileIcon}>
        <DownloadRing source={media.source}>
          <TypeIcon size={20} />
        </DownloadRing>
      </span>
      <span className={css.fileInfo}>
        <Tooltip content={filename} multiline>
          <span className={css.fileName}>{filename}</span>
        </Tooltip>
        {(size !== undefined || note) && (
          <span className={css.fileSize}>
            {size !== undefined && formatFileSize(size)}
            {size !== undefined && note && ' · '}
            {note}
          </span>
        )}
      </span>
      <ItemActionButtons actions={actions} />
      {kind && previewOpen && requestFullRes && (
        <FilePreviewModal
          load={requestFullRes}
          filename={filename}
          kind={kind}
          source={media.source}
          onClose={() => setPreviewOpen(false)}
        />
      )}
    </div>
  );
}
