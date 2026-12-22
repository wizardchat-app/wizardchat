import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ImageIcon, PencilSimpleIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react';
import type { PersonaTrigger, SavedPersona } from '@wizardchat/core';
import { useClient } from '@/app/data';
import { useToast } from '@/app/hooks/useToast';
import { useCropImage } from '@/app/hooks/useCropImage';
import { anchorFromElement, useContextMenu } from '@/app/hooks/useContextMenu';
import { getErrorMessage } from '@/util/error';
import { Modal } from '@/app/components/Modal';
import { Button, IconButton } from '@/app/components/Button';
import { Field } from '@/app/components/Field';
import { Input } from '@/app/components/Input';
import { Toggle } from '@/app/components/Toggle';
import { Avatar } from '@/app/components/Avatar';
import * as panelCss from '@/app/components/Settings/Settings.css';
import * as css from './Personas.css';

const blankTrigger = (): PersonaTrigger => ({ prefix: null, suffix: null, keepTrigger: false });

export function PersonaEditor({
  persona,
  onClose,
}: {
  persona: SavedPersona | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const client = useClient();
  const toast = useToast();
  const cropImage = useCropImage();
  const { openContextMenuAt } = useContextMenu();
  const avatarButton = useRef<HTMLButtonElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [id] = useState(() => persona?.id ?? crypto.randomUUID());
  const [name, setName] = useState(persona?.displayName ?? '');
  const [avatarUrl, setAvatarUrl] = useState(persona?.avatarUrl ?? null);
  const [triggers, setTriggers] = useState<PersonaTrigger[]>(persona?.triggers ?? []);
  const [busy, setBusy] = useState(false);

  const updateTrigger = (index: number, change: Partial<PersonaTrigger>) =>
    setTriggers((list) => list.map((tr, i) => (i === index ? { ...tr, ...change } : tr)));

  const pickAvatar = async (picked: File | undefined) => {
    if (!picked) return;
    const file = await cropImage(picked, 'circle');
    if (!file) return;
    setBusy(true);
    try {
      setAvatarUrl(await client.uploadMedia(new Uint8Array(await file.arrayBuffer()), file.type));
    } catch (err) {
      toast.error(t('common.error', { error: getErrorMessage(err) }));
    } finally {
      setBusy(false);
    }
  };

  const openAvatarMenu = () =>
    openContextMenuAt(
      [
        {
          label: t('settings.profile.changeAvatar'),
          icon: <ImageIcon size={16} />,
          onClick: () => fileInput.current?.click(),
        },
        ...(avatarUrl
          ? [
              {
                label: t('common.removeAvatar'),
                icon: <TrashIcon size={16} />,
                danger: true,
                onClick: () => setAvatarUrl(null),
              },
            ]
          : []),
      ],
      anchorFromElement(avatarButton.current),
      avatarButton.current
    );

  const save = async () => {
    setBusy(true);
    try {
      await client.savePersona({
        id,
        displayName: name.trim() || null,
        avatarUrl,
        triggers: triggers
          .map((tr) => ({ ...tr, prefix: tr.prefix || null, suffix: tr.suffix || null }))
          .filter((tr) => tr.prefix || tr.suffix),
      });
      onClose();
    } catch (err) {
      toast.error(t('common.error', { error: getErrorMessage(err) }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={persona ? t('settings.personas.edit') : t('settings.personas.new')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void save()} disabled={busy || !name.trim()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className={css.editorBody}>
        <div className={css.editorHead}>
          <Input
            label={t('common.name')}
            value={name}
            maxLength={255}
            data-dialog-autofocus
            onChange={(e) => setName(e.target.value)}
          />
          <button
            ref={avatarButton}
            type="button"
            className={css.avatarButton}
            aria-label={t('settings.profile.editAvatar')}
            aria-haspopup="menu"
            disabled={busy}
            onClick={openAvatarMenu}
          >
            <Avatar
              name={name || '?'}
              id={id}
              mxcUrl={avatarUrl}
              client={client}
              size="xl"
              placeholder="logo"
            />
            <span className={panelCss.avatarOverlay}>
              <PencilSimpleIcon size={24} weight="fill" className={panelCss.whiteIcon} />
            </span>
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            className={panelCss.hiddenInput}
            onChange={(e) => {
              void pickAvatar(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
        <Field label={t('settings.personas.triggers')}>
          <p className={panelCss.settingNote}>{t('settings.personas.triggersNote')}</p>
          {triggers.length > 0 && (
            <div className={css.triggerList}>
              {triggers.map((trigger, index) => (
                <div key={index} className={css.triggerRow}>
                  <Input
                    className={css.triggerInput}
                    aria-label={t('settings.personas.prefix')}
                    placeholder={t('settings.personas.prefix')}
                    value={trigger.prefix ?? ''}
                    onChange={(e) => updateTrigger(index, { prefix: e.target.value })}
                  />
                  <Input
                    className={css.triggerInput}
                    aria-label={t('settings.personas.suffix')}
                    placeholder={t('settings.personas.suffix')}
                    value={trigger.suffix ?? ''}
                    onChange={(e) => updateTrigger(index, { suffix: e.target.value })}
                  />
                  <span className={css.triggerKeep}>
                    <Toggle
                      size="sm"
                      checked={trigger.keepTrigger}
                      ariaLabel={t('settings.personas.keepTrigger')}
                      onChange={(keepTrigger) => updateTrigger(index, { keepTrigger })}
                    />
                    {t('settings.personas.keepTrigger')}
                  </span>
                  <IconButton
                    danger
                    aria-label={t('common.remove')}
                    tooltip={t('common.remove')}
                    onClick={() => setTriggers((list) => list.filter((_, i) => i !== index))}
                  >
                    <TrashIcon size={16} />
                  </IconButton>
                </div>
              ))}
            </div>
          )}
          <Button
            variant="secondary"
            size="sm"
            className={css.addTrigger}
            onClick={() => setTriggers((list) => [...list, blankTrigger()])}
          >
            <PlusIcon size={16} className={panelCss.iconBefore} />
            {t('settings.personas.addTrigger')}
          </Button>
        </Field>
      </div>
    </Modal>
  );
}
