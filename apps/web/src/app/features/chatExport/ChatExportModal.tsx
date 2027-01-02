import { useEffect, useRef, useState } from 'react';
import { atom, useAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { Button } from '@/app/components/Button';
import { Field } from '@/app/components/Field';
import { Modal } from '@/app/components/Modal/Modal';
import { Select } from '@/app/components/Select';
import { Spinner } from '@/app/components/Spinner';
import { ToggleRow } from '@/app/components/Toggle';
import { useSavedFileToast } from '@/app/features/timeline/message/useSaveMedia';
import { useTimeFormat } from '@/app/hooks/useTimeFormat';
import { useToast } from '@/app/hooks/useToast';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import { getErrorMessage } from '@/util/error';
import { exportChat, type ExportFormat, type ExportProgress, type ExportRange } from './exportChat';
import { MAX_FILES_MB } from './exportFiles';
import * as css from './ChatExportModal.css';

export const chatExportAtom = atom<{ roomId: string; name: string } | null>(null);

export function ChatExportModal() {
  const { t, i18n } = useTranslation();
  const [room, setRoom] = useAtom(chatExportAtom);
  const [format, setFormat] = useState<ExportFormat>('html');
  const [range, setRange] = useState<ExportRange>('all');
  const [attachments, setAttachments] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const running = useRef<AbortController | null>(null);
  const toast = useToast();
  const savedToast = useSavedFileToast();
  const { time, dateTime } = useTimeFormat();

  useEffect(() => () => running.current?.abort(), []);

  const close = () => {
    running.current?.abort();
    setProgress(null);
    setRoom(null);
  };

  const start = async () => {
    const client = getMatrixClientOrNull();
    if (!client || !room) return;
    const controller = new AbortController();
    running.current = controller;
    setProgress({ step: 'messages', count: 0 });
    try {
      const saved = await exportChat(
        client,
        {
          roomId: room.roomId,
          roomName: room.name,
          format,
          range,
          attachments,
          language: i18n.language,
          direction: i18n.dir(),
          t,
          time,
          dateTime,
        },
        controller.signal,
        setProgress
      );
      if (saved) {
        savedToast(saved);
        setRoom(null);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      toast.error(t('common.error', { error: getErrorMessage(error) }));
    }
    setProgress(null);
  };

  return (
    <Modal
      open={!!room}
      onClose={progress ? undefined : close}
      title={t('room.export.title')}
      size="sm"
      zIndex={7000}
      footer={
        <>
          <Button variant="secondary" size="md" onClick={close}>
            {t('common.cancel')}
          </Button>
          {!progress && (
            <Button variant="primary" size="md" onClick={() => void start()}>
              {t('room.export.action')}
            </Button>
          )}
        </>
      }
    >
      {progress ? (
        <div className={css.progress} role="status">
          <Spinner size="sm" />
          {progress.step === 'messages'
            ? t('room.export.loadingMessages', { count: progress.count })
            : t('room.export.loadingFiles', { done: progress.done, total: progress.total })}
        </div>
      ) : (
        <div className={css.body}>
          <Field label={t('room.export.format')}>
            <Select
              value={format}
              onChange={setFormat}
              options={[
                { value: 'html', label: t('room.export.html') },
                { value: 'json', label: t('room.export.json') },
              ]}
            />
          </Field>
          <Field label={t('room.export.range')}>
            <Select
              value={range}
              onChange={setRange}
              options={[
                { value: 'all', label: t('room.export.all') },
                { value: 'year', label: t('room.export.lastYear') },
                { value: 'month', label: t('room.export.lastMonth') },
              ]}
            />
          </Field>
          <ToggleRow
            label={t('room.export.attachments')}
            description={t('room.export.attachmentsNote', {
              limit: `${MAX_FILES_MB} MB`,
            })}
            checked={attachments}
            onChange={setAttachments}
          />
          <p className={css.note}>{t('room.export.notEncrypted')}</p>
        </div>
      )}
    </Modal>
  );
}
