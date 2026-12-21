import React, { useState, useRef, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { HistoryVisibility, JoinRule } from '@wizardchat/core';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpIcon,
  FlagIcon,
  ImageIcon,
  PencilSimpleIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import { useSetAtom } from 'jotai';
import { reportMessageAtom } from '@/app/store/atoms';
import { useConfirm } from '@/app/hooks/useConfirm';
import { useCropImage } from '@/app/hooks/useCropImage';
import {
  parentSpacesOf,
  refreshRoomSettings,
  useClient,
  useMembers,
  useRoom,
  useRoomDetails,
  useRoomSettings,
  useSpaceGraph,
  useUserId,
} from '@/app/data';
import { Avatar, fetchMediaBlobUrl } from '@/app/components/Avatar';
import { Button } from '@/app/components/Button';
import { Input } from '@/app/components/Input';
import { MediaLightbox } from '@/app/components/MediaLightbox/MediaLightbox';
import { Select } from '@/app/components/Select';
import { useToast } from '@/app/hooks/useToast';
import { anchorFromElement, useContextMenu } from '@/app/hooks/useContextMenu';
import { FormattedTopic, TopicEditor } from './TopicEditor';
import * as topicCss from './TopicEditor.css';
import { useCanSendState } from '@/app/hooks/useCanSendState';
import { getErrorMessage } from '@/util/error';
import { joinRuleToAccess } from '@/util/matrix';
import { Toggle } from '@/app/components/Toggle';
import * as css from '@/app/components/Settings/Settings.css';
import { NicknameSection } from './NicknameSection';
import { AddressesSection } from './AddressesSection';
import { RoomBridges } from './RoomBridges';
import { useRoomActions } from '@/app/pages/client/hooks/useRoomActions';
import { SignOutIcon } from '@/app/components/icons/directional';

type AccessOption = 'invite' | 'restricted' | 'public' | 'knock';

interface GeneralPanelProps {
  roomId: string;
  onClose: () => void;
}

export function GeneralPanel({ roomId, onClose }: GeneralPanelProps) {
  const { t } = useTranslation();
  const client = useClient();
  const queryClient = useQueryClient();
  const myUserId = useUserId();
  const confirmDialog = useConfirm();
  const cropImage = useCropImage();
  const toast = useToast();
  const setReport = useSetAtom(reportMessageAtom);
  const fileRef = useRef<HTMLInputElement>(null);
  const avatarRef = useRef<HTMLDivElement>(null);
  const { openContextMenuAt } = useContextMenu();

  const { data: settings } = useRoomSettings(roomId);
  const details = useRoomDetails(roomId);
  const summary = useRoom(roomId);
  const isDm = !!summary?.isDirect;
  const room = settings ?? null;
  const graph = useSpaceGraph();
  const { data: roomMembers } = useMembers(roomId);
  const refresh = () => refreshRoomSettings(queryClient, roomId);

  const currentName: string = details?.name ?? settings?.name ?? '';
  const currentTopic: string = details?.topic ?? settings?.topic ?? '';
  const currentAvatarMxc: string | null = details?.avatarUrl ?? settings?.avatarUrl ?? null;
  // A DM without its own avatar shows the other person's, as the room list does
  const shownAvatarMxc = currentAvatarMxc ?? (isDm ? (summary?.dmUserAvatar ?? null) : null);
  const isEncrypted: boolean = details?.isEncrypted ?? settings?.encrypted ?? false;
  const currentJoinRule: string = settings?.joinRule ?? 'invite';
  const currentHistory: HistoryVisibility = settings?.historyVisibility ?? 'joined';
  const roomName = currentName;

  const can = useCanSendState(roomId);
  const canSetName = can('m.room.name');
  const canSetTopic = can('m.room.topic');
  const canSetAvatar = can('m.room.avatar');
  const canEditIdentity = canSetName || canSetTopic || canSetAvatar;
  const canEnableEncryption = can('m.room.encryption');
  const canSetJoinRules = can('m.room.join_rules');
  const canSetHistory = can('m.room.history_visibility');

  const spaceId = parentSpacesOf(graph, roomId)[0] ?? null;

  const historyOptions: { value: HistoryVisibility; label: string }[] = [
    { value: 'world_readable', label: t('room.settings.security.historyAnyone') },
    { value: 'shared', label: t('room.settings.security.historyShared') },
    { value: 'invited', label: t('room.settings.security.historyInvited') },
    { value: 'joined', label: t('room.settings.security.historyMembersSinceJoin') },
  ];

  const [name, setName] = useState(currentName);
  const [topic, setTopic] = useState(currentTopic);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [access, setAccess] = useState<AccessOption>(
    joinRuleToAccess(currentJoinRule) as AccessOption
  );
  const [history, setHistory] = useState<HistoryVisibility>(currentHistory);
  const [historySaving, setHistorySaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [accessSaving, setAccessSaving] = useState(false);
  const [upgrading, setUpgrading] = useState(false);
  const [enablingEncryption, setEnablingEncryption] = useState(false);

  const navigate = useNavigate();

  const isDirty = name !== currentName || topic !== currentTopic || avatarFile !== null;

  useEffect(() => {
    setName(currentName);
    setTopic(currentTopic);
    setHistory(currentHistory);
    setAvatarFile(null);
    setAvatarPreview(null);
    setEditing(false);
  }, [roomId, currentName, currentTopic, currentHistory]);

  useEffect(() => {
    setAccess(joinRuleToAccess(currentJoinRule) as AccessOption);
  }, [roomId, currentJoinRule]);

  const handleAvatarSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    const file = await cropImage(picked, 'circle');
    if (!file) return;
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  };

  const openAvatarMenu = () =>
    openContextMenuAt(
      [
        {
          label: t('settings.profile.changeAvatar'),
          icon: <ImageIcon size={16} />,
          onClick: () => fileRef.current?.click(),
        },
        ...(currentAvatarMxc || avatarPreview
          ? [
              {
                label: isDm ? t('room.settings.general.resetAvatar') : t('common.removeAvatar'),
                icon: <TrashIcon size={16} />,
                danger: true,
                onClick: () => {
                  if (currentAvatarMxc) {
                    void handleRemoveAvatar();
                  } else {
                    setAvatarFile(null);
                    setAvatarPreview(null);
                  }
                },
              },
            ]
          : []),
      ],
      anchorFromElement(avatarRef.current),
      avatarRef.current
    );

  const handleRemoveAvatar = async () => {
    const ok = await confirmDialog(
      isDm
        ? {
            title: t('room.settings.general.resetAvatar'),
            message: t('room.dm.resetAvatarConfirm', {
              name: summary?.dmUserName ?? summary?.dmUserId ?? roomName,
            }),
          }
        : {
            title: t('common.removeAvatar'),
            message: t('common.removeAvatarConfirm'),
            danger: true,
          }
    );
    if (!ok) return;
    try {
      await client.removeRoomAvatar(roomId);
      void refresh();
      setAvatarFile(null);
      setAvatarPreview(null);
    } catch (err) {
      toast.error(t('common.saveFailed', { error: getErrorMessage(err) }));
    }
  };

  const handleUpgrade = async () => {
    const confirmed = await confirmDialog({
      title: t('room.upgrade.title'),
      message: t('room.upgrade.confirm'),
      danger: true,
    });
    if (!confirmed || !room) return;
    setUpgrading(true);
    try {
      // Find parent spaces before upgrade
      const parentSpaces = parentSpacesOf(graph, roomId);

      const { defaultRoomVersion: newVersion } = await client.serverCapabilities();
      const newRoomId = await client.upgradeRoom(roomId, newVersion);

      const joinRule = settings?.joinRule;
      if (joinRule !== 'public') {
        const members = (roomMembers ?? []).filter((m) => !m.isInvite);
        await Promise.allSettled(
          members
            .filter((m) => m.userId !== myUserId)
            .map((m) => client.invite(newRoomId, m.userId))
        );
      }

      // Re-attach new room to parent spaces
      await Promise.allSettled(
        parentSpaces.map((parentId) => client.addToSpace(parentId, newRoomId, false))
      );

      onClose();
      navigate(`/r/${encodeURIComponent(newRoomId)}`);
    } catch (err) {
      toast.error(t('room.upgrade.failed', { error: getErrorMessage(err) }));
    } finally {
      setUpgrading(false);
    }
  };

  const handleAccessChange = async (value: AccessOption) => {
    if (!room || value === access || accessSaving) return;
    setAccess(value);
    setAccessSaving(true);
    try {
      await client.setJoinRule(
        roomId,
        value as JoinRule,
        value === 'restricted' && spaceId ? [spaceId] : []
      );
      await refresh();
    } catch (err) {
      setAccess(joinRuleToAccess(currentJoinRule) as AccessOption);
      toast.error(t('common.saveFailed', { error: getErrorMessage(err) }));
    } finally {
      setAccessSaving(false);
    }
  };

  const handleCancelEdit = () => {
    setName(currentName);
    setTopic(currentTopic);
    setAvatarFile(null);
    setAvatarPreview(null);
    setEditing(false);
  };

  const handleSave = async () => {
    if (!room) return;
    setSaving(true);
    try {
      const ops: Promise<unknown>[] = [];
      if (avatarFile) {
        const bytes = new Uint8Array(await avatarFile.arrayBuffer());
        ops.push(client.setRoomAvatar(roomId, bytes, avatarFile.type || 'image/png'));
      }
      if (name.trim() !== currentName) ops.push(client.setRoomName(roomId, name.trim()));
      if (topic !== currentTopic) ops.push(client.setRoomTopicMarkdown(roomId, topic));

      await Promise.all(ops);
      void refresh();
      setAvatarFile(null);
      setAvatarPreview(null);
      setEditing(false);
    } catch (err) {
      toast.error(t('common.saveFailed', { error: getErrorMessage(err) }));
    } finally {
      setSaving(false);
    }
  };

  const handleEnableEncryption = async () => {
    if (!room || isEncrypted || !canEnableEncryption) return;

    let message = t('room.settings.general.encryptionConfirm');
    if (joinRuleToAccess(room.joinRule) === 'public') {
      message = `${t('room.settings.general.encryptionPublicRoomWarning')}\n\n${message}`;
    }

    const ok = await confirmDialog({
      title: t('room.settings.general.e2ee'),
      message,
      danger: true,
    });
    if (!ok) return;

    setEnablingEncryption(true);
    try {
      await client.enableEncryption(roomId);
      void refresh();
    } catch (err) {
      toast.error(
        t('room.settings.general.encryptionEnableFailed', { error: getErrorMessage(err) })
      );
    } finally {
      setEnablingEncryption(false);
    }
  };

  const handleHistoryChange = async (value: HistoryVisibility) => {
    if (!room || value === currentHistory || historySaving) return;
    setHistory(value);
    setHistorySaving(true);
    try {
      await client.setHistoryVisibility(roomId, value);
      await refresh();
    } catch (err) {
      setHistory(currentHistory);
      toast.error(t('common.saveFailed', { error: getErrorMessage(err) }));
    } finally {
      setHistorySaving(false);
    }
  };

  const roomActions = useRoomActions();
  const isSpace = !!room?.isSpace;
  const leaveLabel = isSpace ? t('space.leave') : isDm ? t('room.dm.leaveDm') : t('room.leaveRoom');

  const handleLeave = async () => {
    const name = roomName || summary?.name || roomId;
    const left = isSpace
      ? await roomActions.leaveSpace(roomId, name)
      : await roomActions.leaveRoom(roomId, name);
    if (left) onClose();
  };

  const handleReportRoom = async () => {
    const reason = await new Promise<string | null>((resolve) => {
      setReport({ open: true, kind: 'room', roomId, eventId: '', senderId: '', resolve });
    });
    if (reason === null) return;
    try {
      await client.reportRoom(roomId, reason);
      toast.success(t('room.reportRoomSuccess'));
    } catch (err) {
      toast.error(t('room.reportRoomFailed', { error: getErrorMessage(err) }));
    }
  };

  return (
    <div>
      <h2 className={css.panelTitle}>{t('room.settings.general.title')}</h2>

      <div className={css.section}>
        <div className={css.avatarRow}>
          {editing ? (
            <div className={css.profileFields}>
              <Input
                label={t('room.name')}
                placeholder={t('room.namePlaceholder')}
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={!canSetName}
                maxLength={255}
              />
              <TopicEditor
                client={client}
                value={topic}
                onChange={setTopic}
                disabled={!canSetTopic}
              />
            </div>
          ) : (
            <div className={topicCss.profileInfo}>
              <h3 className={topicCss.profileName} dir="auto">
                {roomName || summary?.name}
              </h3>
              {currentTopic.trim() && (
                <FormattedTopic
                  client={client}
                  topic={currentTopic}
                  html={details?.topicHtml}
                  className={topicCss.profileTopic}
                />
              )}
              {canEditIdentity && (
                <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
                  <PencilSimpleIcon size={14} className={topicCss.editIcon} />
                  {t('common.edit')}
                </Button>
              )}
            </div>
          )}
          <div className={css.avatarUploadWrap}>
            <div
              ref={avatarRef}
              className={
                (editing && canSetAvatar) || currentAvatarMxc || avatarPreview
                  ? css.avatarClickable
                  : css.avatarStatic
              }
              onClick={async () => {
                if (editing && canSetAvatar) {
                  openAvatarMenu();
                  return;
                }
                if (currentAvatarMxc || avatarPreview) {
                  if (avatarPreview) {
                    setLightboxSrc(avatarPreview);
                  } else if (currentAvatarMxc) {
                    const blob = await fetchMediaBlobUrl(currentAvatarMxc, client);
                    if (blob) setLightboxSrc(blob);
                  }
                  return;
                }
              }}
            >
              {avatarPreview ? (
                <img src={avatarPreview} alt="preview" className={css.avatarPreviewImg} />
              ) : (
                <Avatar
                  name={roomName}
                  id={roomId}
                  mxcUrl={shownAvatarMxc}
                  client={client}
                  size="xl"
                />
              )}
              {editing && canSetAvatar && (
                <div className={css.avatarOverlay}>
                  <PencilSimpleIcon size={24} weight="fill" className={css.whiteIcon} />
                </div>
              )}
            </div>
            {lightboxSrc && (
              <MediaLightbox
                src={lightboxSrc}
                name={roomName}
                client={client}
                avatarMxc={currentAvatarMxc}
                onClose={() => setLightboxSrc(null)}
              />
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className={css.hiddenInput}
              onChange={(e) => void handleAvatarSelect(e)}
            />
          </div>
        </div>
      </div>

      {editing ? (
        <div className={css.actions}>
          <Button
            variant="primary"
            loading={saving}
            spinnerWhileLoading
            onClick={handleSave}
            disabled={!isDirty}
          >
            {t('common.save')}
          </Button>
          <Button variant="secondary" onClick={handleCancelEdit} disabled={saving}>
            {t('common.cancel')}
          </Button>
        </div>
      ) : null}

      <div className={css.divider} />

      <NicknameSection roomId={roomId} />

      <div className={css.divider} />

      <div className={css.section}>
        <h3 className={css.sectionTitle}>{t('room.settings.security.title')}</h3>

        <div className={css.settingRow}>
          <div className={css.settingInfo}>
            <span className={css.settingLabel}>{t('room.settings.security.access')}</span>
          </div>
          <Select
            aria-label={t('room.settings.security.access')}
            value={access}
            disabled={!canSetJoinRules || accessSaving}
            options={[
              { value: 'invite', label: t('room.settings.security.accessInvite') },
              ...(spaceId
                ? [{ value: 'restricted', label: t('room.settings.security.accessSpaceMembers') }]
                : []),
              { value: 'knock', label: t('room.settings.security.accessKnock') },
              { value: 'public', label: t('room.settings.security.accessPublic') },
            ]}
            onChange={(v) => void handleAccessChange(v as AccessOption)}
          />
        </div>

        <div className={css.settingRow}>
          <div className={css.settingInfo}>
            <span className={css.settingLabel}>{t('room.settings.security.messageHistory')}</span>
            <span className={css.settingNote}>{t('room.settings.security.historyNote')}</span>
          </div>
          <Select
            aria-label={t('room.settings.security.messageHistory')}
            value={history}
            disabled={!canSetHistory || historySaving}
            options={historyOptions}
            onChange={(v) => handleHistoryChange(v as HistoryVisibility)}
          />
        </div>

        {room && !room.isSpace && (
          <div className={css.settingRow}>
            <div className={css.settingInfo}>
              <span className={css.settingLabel}>{t('room.settings.general.e2ee')}</span>
              <span className={css.settingNote}>
                {isEncrypted
                  ? t('room.settings.general.encryptionEnabledNote')
                  : t('room.settings.general.encryptionNote')}
              </span>
            </div>
            <Toggle
              checked={isEncrypted}
              disabled={isEncrypted || !canEnableEncryption || enablingEncryption}
              onChange={(checked) => {
                if (checked) handleEnableEncryption();
              }}
              ariaLabel={t('room.settings.general.e2ee')}
            />
          </div>
        )}
      </div>

      <div className={css.divider} />

      <AddressesSection roomId={roomId} />

      <RoomBridges roomId={roomId} />

      {can('m.room.tombstone') && room && (
        <>
          <div className={css.divider} />

          <div className={css.section}>
            <h3 className={css.sectionTitle}>{t('room.upgrade.title')}</h3>
            <p className={css.settingNote}>
              {t('room.upgrade.currentVersion', { version: room.roomVersion })}
            </p>
            <Button
              variant="secondary"
              loading={upgrading}
              onClick={handleUpgrade}
              disabled={saving}
            >
              <ArrowUpIcon size={16} className={css.iconBefore} />
              {t('room.upgrade.title')}
            </Button>
          </div>
        </>
      )}

      <div className={css.divider} />

      <div className={`${css.section} ${css.actionStack}`}>
        <Button variant="danger" onClick={() => void handleLeave()}>
          <SignOutIcon size={16} className={css.iconBefore} />
          {leaveLabel}
        </Button>
        <Button variant="danger" onClick={handleReportRoom}>
          <FlagIcon size={16} className={css.iconBefore} />
          {t('room.reportRoom')}
        </Button>
      </div>
    </div>
  );
}
