import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { RoomWidget } from '@/app/hooks/useWidgets';
import { Modal } from '@/app/components/Modal';
import { Button } from '@/app/components/Button';
import { Input } from '@/app/components/Input';
import { errorCode } from '@/core/client';
import { getErrorMessage } from '@/util/error';
import * as css from './AddWidgetModal.css';

interface Props {
  widget: RoomWidget | null;
  onClose: () => void;
  onSave: (stateKey: string, name: string, url: string) => Promise<void>;
}

export function EditWidgetModal({ widget, onClose, onSave }: Props) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!widget) return;
    setName(widget.name);
    setUrl(widget.url);
    setError(null);
  }, [widget]);

  const canSave = name.trim() !== '' && url.trim() !== '';

  const save = async () => {
    if (!widget || !canSave) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(widget.stateKey, name.trim(), url.trim());
      onClose();
    } catch (err) {
      setError(
        errorCode(err) === 'invalidWidgetLink'
          ? t('room.widgets.invalidUrl')
          : t('room.settings.widgets.widgetSaveFailed', { error: getErrorMessage(err) })
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={!!widget}
      onClose={onClose}
      title={t('room.settings.widgets.editWidget')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={saving} disabled={!canSave} onClick={save}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form
        className={css.form}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Input
          data-dialog-autofocus
          label={t('common.name')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Input
          label={t('room.settings.widgets.url')}
          helperText={t('room.settings.widgets.urlHint')}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          error={error ?? undefined}
        />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
