import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { CaretUpDownIcon } from '@phosphor-icons/react';
import type { DraftPersona, RoomPersona, WizardClient } from '@wizardchat/core';
import { Avatar } from '@/app/components/Avatar';
import { anchorFromElement, useContextMenu } from '@/app/hooks/useContextMenu';
import { useUsernameColor } from '@/app/hooks/useUsernameColor';
import { useProfile } from '@/app/hooks/useProfile';
import { usePersonas } from '@/app/features/settings/personas/usePersonas';
import * as css from '../Composer.css';

export function PersonaStrip({
  client,
  roomId,
  text,
}: {
  client: WizardClient;
  roomId: string;
  text: string;
}) {
  const { t } = useTranslation();
  const catalog = usePersonas(client);
  const { profile } = useProfile();
  const colorFor = useUsernameColor(roomId);
  const { openContextMenuAt } = useContextMenu();
  const [room, setRoom] = useState<RoomPersona | null>(null);
  const [draft, setDraft] = useState<DraftPersona | null>(null);

  useEffect(() => {
    let cancelled = false;
    client
      .roomPersona(roomId)
      .then((value) => !cancelled && setRoom(value))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [client, roomId, catalog]);

  useEffect(() => {
    let cancelled = false;
    client
      .draftPersona(roomId, text)
      .then((value) => !cancelled && setDraft(value))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [client, roomId, text, room, catalog]);

  const personas = catalog?.personas ?? [];
  if (personas.length === 0) return null;

  const persona = draft?.persona ?? null;
  const choose = (id: string | null) =>
    void client
      .setRoomPersona(roomId, id)
      .then(setRoom)
      .catch(() => {});
  const accountDefault = personas.find((p) => p.id === catalog?.defaultId);
  const openMenu = (trigger: HTMLElement) =>
    openContextMenuAt(
      [
        {
          label: t('composer.persona.followDefault', {
            name: accountDefault?.displayName ?? t('composer.persona.yourself'),
          }),
          checked: room?.roomDefault == null,
          onClick: () => choose(null),
        },
        {
          label: t('composer.persona.yourself'),
          checked: room?.roomDefault === '',
          onClick: () => choose(''),
        },
        ...personas.map((p) => ({
          label: p.displayName ?? p.id,
          icon: (
            <Avatar
              name={p.displayName ?? '?'}
              id={p.id}
              mxcUrl={p.avatarUrl}
              client={client}
              size="xs"
              placeholder="logo"
            />
          ),
          checked: room?.roomDefault === p.id,
          onClick: () => choose(p.id),
        })),
      ],
      anchorFromElement(trigger),
      trigger
    );

  return (
    <button
      type="button"
      className={css.personaStrip}
      aria-label={t('composer.persona.choose')}
      onClick={(e) => openMenu(e.currentTarget)}
    >
      {persona ? (
        <Avatar
          name={persona.displayName ?? '?'}
          id={persona.id}
          mxcUrl={persona.avatarUrl}
          client={client}
          size="xs"
          placeholder="logo"
        />
      ) : (
        <Avatar
          name={profile?.displayName ?? '?'}
          id={client.userId()}
          mxcUrl={profile?.avatarUrl}
          client={client}
          size="xs"
          placeholder="logo"
        />
      )}
      <span className={css.replyText}>
        {persona ? (
          <Trans
            i18nKey="composer.persona.sendingAs"
            values={{ name: persona.displayName ?? persona.id }}
            components={{
              name: (
                <span
                  className={css.replyName}
                  style={{ color: colorFor(client.userId(), persona.id) }}
                />
              ),
            }}
          />
        ) : (
          t('composer.persona.sendingAsYourself')
        )}
        {draft?.triggered && (
          <span className={css.statusMeta}>{t('composer.persona.byTrigger')}</span>
        )}
      </span>
      <CaretUpDownIcon size={14} aria-hidden />
    </button>
  );
}
