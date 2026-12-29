import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { WizardClient } from '@wizardchat/core';
import { ChatsIcon } from '@phosphor-icons/react';
import { Modal } from '@/app/components/Modal';
import { Button } from '@/app/components/Button';
import { Input } from '@/app/components/Input';
import { MarkdownEditor } from '@/app/features/room/roomsettings/TopicEditor';
import { useToast } from '@/app/hooks/useToast';
import { getErrorMessage } from '@/util/error';
import { isMod } from '@/app/features/timeline/composer/editor/keyboard';

interface Props {
  client: WizardClient;
  roomId: string;
  open: boolean;
  onClose: () => void;
  onSent: (eventId: string) => void;
}

export function NewPostModal({ client, roomId, open, onClose, onSent }: Props) {
  const { t } = useTranslation();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const canSend = title.trim().length > 0 && !sending;

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    try {
      const eventId = await client.sendPost(roomId, title, body);
      setTitle('');
      setBody('');
      onSent(eventId);
    } catch (err) {
      toast.error(t('common.error', { error: getErrorMessage(err) }));
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title={t('forum.newThread')}
      titleIcon={<ChatsIcon size={20} />}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={sending} disabled={!canSend} onClick={send}>
            {t('forum.publish')}
          </Button>
        </>
      }
    >
      <Input
        label={t('forum.title')}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        data-dialog-autofocus
        maxLength={255}
      />
      <MarkdownEditor
        client={client}
        label={t('forum.message')}
        value={body}
        onChange={setBody}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && isMod(e) && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void send();
          }
        }}
        rows={8}
      />
    </Modal>
  );
}
