import React, { useState, useRef, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { JoinRule } from '@wizardchat/core';
import { useAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { ImageIcon, PencilSimpleIcon, TrashIcon } from '@phosphor-icons/react';
import { developerModeAtom } from '@/app/store/atoms';
import { useConfirm } from '@/app/hooks/useConfirm';
import { useCropImage } from '@/app/hooks/useCropImage';
import { refreshRoomSettings, useClient, useRoomDetails, useRoomSettings } from '@/app/data';
import { Avatar, fetchMediaBlobUrl } from '@/app/components/Avatar';
import { Button, CopyButton } from '@/app/components/Button';
import { Input } from '@/app/components/Input';
import { MediaLightbox } from '@/app/components/MediaLightbox/MediaLightbox';
import { Select } from '@/app/components/Select';
import { useToast } from '@/app/hooks/useToast';
import { anchorFromElement, useContextMenu } from '@/app/hooks/useContextMenu';
import { FormattedTopic, TopicEditor } from '@/app/features/room/roomsettings/TopicEditor';
import * as topicCss from '@/app/features/room/roomsettings/TopicEditor.css';
import { useCanSendState } from '@/app/hooks/useCanSendState';
import { getErrorMessage } from '@/util/error';
import { joinRuleToAccess } from '@/util/matrix';
import * as css from '@/app/components/Settings/Settings.css';
import { NicknameSection } from '@/app/features/room/roomsettings/NicknameSection';
import { AddressesSection } from '@/app/features/room/roomsettings/AddressesSection';
import { LeaveReportSection } from '@/app/features/room/roomsettings/LeaveReportSection';
import { SpaceVersionSection } from './SpaceVersionSection';

type AccessOption = 'invite' | 'restricted' | 'public' | 'knock';

interface GeneralPanelProps {
  spaceId: string;
  onClose: () => void;
}

export function GeneralPanel({ spaceId, onClose }: GeneralPanelProps) {
  const { t } = useTranslation();
  const client = useClient();
  const queryClient = useQueryClient();
  const confirmDialog = useConfirm();
  const cropImage = useCropImage();
  const [devModeEnabled] = useAtom(developerModeAtom);
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const avatarRef = useRef<HTMLDivElement>(null);
  const { openContextMenuAt } = useContextMenu();

  const { data: settings } = useRoomSettings(spaceId);
  const details = useRoomDetails(spaceId);
  const space = settings ?? null;
  const refresh = () => refreshRoomSettings(queryClient, spaceId);

  const currentName: string = details?.name ?? settings?.name ?? '';
  const currentTopic: string = details?.topic ?? settings?.topic ?? '';
  const currentAvatarMxc: string | null = details?.avatarUrl ?? settings?.avatarUrl ?? null;
  const currentJoinRule: string = settings?.joinRule ?? 'invite';
  const spaceName = currentName;

  const can = useCanSendState(spaceId);
  const canSetName = can('m.room.name');
  const canSetTopic = can('m.room.topic');
  const canSetAvatar = can('m.room.avatar');
  const canEditIdentity = canSetName || canSetTopic || canSetAvatar;
  const canSetJoinRules = can('m.room.join_rules');

  const [name, setName] = useState(currentName);
  const [topic, setTopic] = useState(currentTopic);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [access, setAccess] = useState<AccessOption>(
    joinRuleToAccess(currentJoinRule) as AccessOption
  );
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [accessSaving, setAccessSaving] = useState(false);

  const isDirty = name !== currentName || topic !== currentTopic || avatarFile !== null;

  useEffect(() => {
    setName(currentName);
    setTopic(currentTopic);
    setAvatarFile(null);
    setAvatarPreview(null);
    setEditing(false);
  }, [spaceId, currentName, currentTopic]);

  useEffect(() => {
    setAccess(joinRuleToAccess(currentJoinRule) as AccessOption);
  }, [spaceId, currentJoinRule]);

  const handleAvatarSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    const file = await cropImage(picked, 'rounded');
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
                label: t('common.removeAvatar'),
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
    const ok = await confirmDialog({
      title: t('common.removeAvatar'),
      message: t('common.removeAvatarConfirm'),
      danger: true,
    });
    if (!ok) return;
    try {
      await client.removeRoomAvatar(spaceId);
      void refresh();
      setAvatarFile(null);
      setAvatarPreview(null);
    } catch (err) {
      toast.error(t('common.error', { error: getErrorMessage(err) }));
    }
  };

  const handleAccessChange = async (value: AccessOption) => {
    if (!space || value === access || accessSaving) return;
    setAccess(value);
    setAccessSaving(true);
    try {
      await client.setJoinRule(spaceId, value as JoinRule, value === 'restricted' ? [spaceId] : []);
      await refresh();
    } catch (err) {
      setAccess(joinRuleToAccess(currentJoinRule) as AccessOption);
      toast.error(t('common.error', { error: getErrorMessage(err) }));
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
    if (!space) return;
    setSaving(true);
    try {
      const ops: Promise<unknown>[] = [];
      if (avatarFile) {
        const bytes = new Uint8Array(await avatarFile.arrayBuffer());
        ops.push(client.setRoomAvatar(spaceId, bytes, avatarFile.type || 'image/png'));
      }
      if (name.trim() !== currentName) ops.push(client.setRoomName(spaceId, name.trim()));
      if (topic !== currentTopic) ops.push(client.setRoomTopicMarkdown(spaceId, topic));

      await Promise.all(ops);
      void refresh();
      setAvatarFile(null);
      setAvatarPreview(null);
      setEditing(false);
    } catch (err) {
      toast.error(t('common.error', { error: getErrorMessage(err) }));
    } finally {
      setSaving(false);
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
                label={t('space.name')}
                placeholder={t('space.namePlaceholder')}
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
                {spaceName}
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
                  name={spaceName}
                  id={spaceId}
                  mxcUrl={currentAvatarMxc}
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
                name={spaceName}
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

      <NicknameSection roomId={spaceId} space />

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
              { value: 'invite', label: t('room.access.invite') },
              { value: 'knock', label: t('room.access.knock') },
              { value: 'public', label: t('room.access.public') },
            ]}
            onChange={(v) => void handleAccessChange(v as AccessOption)}
          />
        </div>
      </div>

      {devModeEnabled && (
        <>
          <div className={css.divider} />

          <div className={css.section}>
            <h3 className={css.sectionTitle}>{t('space.settings.general.spaceId')}</h3>
            <div className={css.tokenRow}>
              <code className={css.tokenField}>{spaceId}</code>
              <CopyButton text={spaceId} />
            </div>
          </div>
        </>
      )}

      <div className={css.divider} />

      <AddressesSection roomId={spaceId} />

      <SpaceVersionSection spaceId={spaceId} />

      <div className={css.divider} />

      <LeaveReportSection
        roomId={spaceId}
        name={spaceName || spaceId}
        kind="space"
        onLeft={onClose}
      />
    </div>
  );
}
