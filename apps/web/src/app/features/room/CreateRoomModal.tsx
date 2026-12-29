import { useState } from 'react';
import { useAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { createRoomOpenAtom, currentRoomIdAtom } from '@/app/store/atoms';
import { getMatrixClient, getMatrixClientOrNull } from '@/client/initMatrix';
import { canSendState, useRoomSettings } from '@/app/data';
import { useToast } from '@/app/hooks/useToast';
import { getErrorMessage } from '@/util/error';
import {
  type Icon,
  ChatsIcon,
  FlaskIcon,
  HashStraightIcon,
  SpeakerHighIcon,
  UsersThreeIcon,
  LockSimpleIcon,
  GlobeHemisphereWestIcon,
} from '@phosphor-icons/react';
import { RoomTypeIcon } from '@/app/components/icons/RoomTypeIcon';
import { Modal } from '@/app/components/Modal';
import { Button } from '@/app/components/Button';
import { Input } from '@/app/components/Input';
import { Field } from '@/app/components/Field';
import { Select, type SelectOption } from '@/app/components/Select';
import { ToggleRow } from '@/app/components/Toggle';

import { FoundersField, useFoundersRoomVersion, type Founder } from './FoundersField';
import * as css from './CreateRoomModal.css';

type RoomType = 'chat' | 'voice' | 'forum';
type AccessOption = 'space' | 'invite' | 'public';

export function CreateRoomModal() {
  const { t } = useTranslation();
  const [state, setState] = useAtom(createRoomOpenAtom);
  const [, setCurrentRoomId] = useAtom(currentRoomIdAtom);
  const toast = useToast();

  const open = state.open;
  const spaceId = state.spaceId ?? null;

  const [name, setName] = useState('');
  const [topic, setTopic] = useState('');
  const [encrypted, setEncrypted] = useState(true);
  const [federated, setFederated] = useState(true);
  const [type, setType] = useState<RoomType>('chat');
  const voiceRoom = type === 'voice';
  const [roomAlias, setRoomAlias] = useState('');
  const [founders, setFounders] = useState<Founder[]>([]);
  const [loading, setLoading] = useState(false);
  // Default to 'space' when opened from inside a space, otherwise 'invite'
  const [access, setAccess] = useState<AccessOption>(spaceId ? 'space' : 'invite');

  const close = () => {
    setState({ open: false });
    setName('');
    setTopic('');
    setEncrypted(true);
    setFederated(true);
    setType('chat');
    setRoomAlias('');
    setAccess('invite');
    setFounders([]);
  };

  const handleAccessChange = (opt: AccessOption) => {
    setAccess(opt);
    // Public rooms cannot be encrypted
    if (opt === 'public') setEncrypted(false);
    else setEncrypted(true);
  };

  const foundersRoomVersion = useFoundersRoomVersion(open);
  const client = getMatrixClientOrNull();
  const { data: spaceSettings } = useRoomSettings(open ? spaceId : null);
  const canCreate = name.trim().length > 0;

  const handleCreate = async () => {
    if (!canCreate) return;

    setLoading(true);
    try {
      const client = getMatrixClient();

      if (spaceId) {
        const myId = client.userId() ?? '';
        if (spaceSettings && !canSendState(spaceSettings, myId, 'm.space.child')) {
          toast.error(t('room.create.insufficientSpacePermission'));
          setLoading(false);
          return;
        }
      }

      const founderIds = foundersRoomVersion ? founders.map((f) => f.userId) : [];

      const roomId = await client.createRoom({
        name: name.trim(),
        topic: topic.trim() || undefined,
        isPublic: access === 'public',
        isVoice: voiceRoom,
        isForum: type === 'forum',
        parentSpaceId: spaceId,
        encrypted: encrypted && access !== 'public',
        federate: federated,
        access: access === 'space' && spaceId ? 'restricted' : null,
        ...(voiceRoom
          ? {
              initialState: [{ type: 'org.matrix.msc3401.call', state_key: '', content: {} }],
              powerLevels: {
                events: {
                  'm.room.name': 50,
                  'm.room.avatar': 50,
                  'm.room.canonical_alias': 50,
                  'm.room.history_visibility': 100,
                  'm.room.power_levels': 100,
                  'm.room.encryption': 100,
                  'm.room.server_acl': 100,
                  'm.room.tombstone': 100,
                  ...(access === 'public' ? { 'm.call.invite': 50 } : {}),
                  'org.matrix.msc3401.call.member': 0,
                },
              },
            }
          : {}),
        ...(founderIds.length > 0 && foundersRoomVersion
          ? { founders: founderIds, roomVersion: foundersRoomVersion, invite: founderIds }
          : {}),
      });

      // Create room alias if a public room with an address
      const aliasToSet = roomAlias.trim();
      if (access === 'public' && aliasToSet) {
        try {
          await client.addRoomAlias(roomId, aliasToSet);
          await client.setCanonicalAlias(roomId, aliasToSet, []);
        } catch (aliasErr) {
          toast.error(t('room.create.aliasCreateFailed', { error: getErrorMessage(aliasErr) }));
        }
      }

      if (roomId && state.sectionTag) {
        await client.setRoomSection(roomId, state.sectionTag).catch(() => {});
      }

      if (roomId) {
        setCurrentRoomId(roomId);
      }
      close();
    } catch (err) {
      toast.error(t('common.error', { error: getErrorMessage(err) }));
    } finally {
      setLoading(false);
    }
  };

  const accessOptions: SelectOption[] = spaceId
    ? [
        { value: 'space', label: t('room.access.spaceMembers') },
        { value: 'invite', label: t('room.create.accessInvite') },
        { value: 'public', label: t('room.create.accessPublic') },
      ]
    : [
        { value: 'invite', label: t('room.create.accessInvite') },
        { value: 'public', label: t('room.create.accessPublic') },
      ];

  const typeOptions: {
    value: RoomType;
    Icon: Icon;
    label: string;
    note: string;
    labs?: boolean;
  }[] = [
    {
      value: 'chat',
      Icon: HashStraightIcon,
      label: t('room.create.typeChat'),
      note: t('room.create.typeChatNote'),
    },
    {
      value: 'voice',
      Icon: SpeakerHighIcon,
      label: t('room.create.typeVoice'),
      note: t('room.create.typeVoiceNote'),
    },
    {
      value: 'forum',
      Icon: ChatsIcon,
      label: t('room.create.typeForum'),
      note: t('room.create.typeForumNote'),
      labs: true,
    },
  ];

  const accessIcon: Record<AccessOption, React.ReactNode> = {
    space: <UsersThreeIcon size={16} />,
    invite: <LockSimpleIcon size={16} />,
    public: <GlobeHemisphereWestIcon size={16} />,
  };

  return (
    <Modal
      open={open}
      onClose={close}
      size="md"
      title={t('room.create.title')}
      titleIcon={
        <RoomTypeIcon isVoice={voiceRoom} isForum={type === 'forum'} size={20} weight="regular" />
      }
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={loading} onClick={handleCreate} disabled={!canCreate}>
            {t('common.create')}
          </Button>
        </>
      }
    >
      <div className={css.typeList} role="radiogroup" aria-label={t('room.create.title')}>
        {typeOptions.map(({ value, Icon, label, note, labs }) => {
          const active = type === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={active}
              className={active ? css.typeOptionActive : css.typeOption}
              onClick={() => setType(value)}
            >
              <span className={active ? css.typeRadioActive : css.typeRadio} />
              <Icon size={20} className={active ? css.typeIconActive : css.typeIcon} />
              <span className={css.typeText}>
                <span>{label}</span>
                <span className={css.typeNote}>{note}</span>
              </span>
              {labs && (
                <span className={css.labsBadge}>
                  <FlaskIcon size={12} weight="fill" />
                  {t('common.labs')}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <Input
        label={t('room.name')}
        placeholder={t('room.namePlaceholder')}
        value={name}
        onChange={(e) => setName(e.target.value)}
        data-dialog-autofocus
        maxLength={255}
      />

      <Input
        label={`${t('room.topic')} (${t('common.optional')})`}
        placeholder={t('room.topicPlaceholder')}
        value={topic}
        onChange={(e) => setTopic(e.target.value)}
      />

      <Field label={t('room.create.access')}>
        <Select
          value={access}
          onChange={(v) => handleAccessChange(v as AccessOption)}
          options={accessOptions}
          icon={accessIcon[access]}
        />
      </Field>

      {/* Room address - only for public rooms */}
      {access === 'public' && (
        <Input
          label={t('room.create.roomAddress')}
          placeholder={t('room.settings.addresses.addressPlaceholder')}
          value={roomAlias}
          onChange={(e) => setRoomAlias(e.target.value)}
        />
      )}

      {/* Encryption - hidden for public rooms */}
      {access !== 'public' && (
        <ToggleRow
          label={t('room.settings.general.e2ee')}
          description={t('room.create.e2eeNote')}
          checked={encrypted}
          onChange={setEncrypted}
          size="sm"
        />
      )}

      <ToggleRow
        label={t('room.create.federation')}
        description={t('room.create.federationNote')}
        checked={federated}
        onChange={setFederated}
        size="sm"
      />

      {foundersRoomVersion && client && (
        <FoundersField client={client} founders={founders} onChange={setFounders} />
      )}
    </Modal>
  );
}
