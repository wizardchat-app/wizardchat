import { useAtom, useAtomValue } from 'jotai';
import { CustomThemes } from './CustomThemes';
import { ThemeModeControl, ThemeSlotPicker } from './ThemeSlotPicker';
import { useTranslation } from 'react-i18next';
import { useTimeFormat } from '@/app/hooks/useTimeFormat';
import {
  themeAtom,
  messageLayoutAtom,
  alignOwnRightAtom,
  prettifyLinksAtom,
  markdownAtom,
  showRoomAvatarsAtom,
  showSpaceAvatarsAtom,
  avatarPlaceholderAtom,
  showLastMessageAtom,
  mergeHomeAndDmsAtom,
  showPresenceDotsAtom,
  showCallUsersAtom,
  roomListTreeAtom,
  roleColorsAtom,
  groupImagesAtom,
  largeEmojiAtom,
  emoticonsToEmojiAtom,
  showJoinLeaveAtom,
  alwaysShowTimeAtom,
  showProfileChangesAtom,
  themedAppIconAtom,
  chatFontSizeAtom,
  chatDensityAtom,
  uiZoomAtom,
  type MessageLayout,
  type ChatDensity,
} from '@/app/store/atoms';
import { CHAT_FONT_SIZES, DEFAULT_CHAT_FONT_SIZE } from '@/app/hooks/useChatDisplaySync';
import { hasThemedLogo } from '@/theme/themeLogos';
import { DEFAULT_UI_ZOOM, UI_ZOOM_LEVELS } from '@/theme/uiDensity';
import { useMemo } from 'react';
import { useProfile } from '@/app/data';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import { Avatar } from '@/app/components/Avatar';
import { Select } from '@/app/components/Select';
import { Slider } from '@/app/components/Slider';
import { ToggleRow } from '@/app/components/Toggle';
import { markdownToHtml } from '@/util/markdownToHtml';
import * as timelineCss from '@/app/features/timeline/Timeline.css';
import * as css from './Appearance.css';
import * as layoutCss from '../Settings.css';
import type { AvatarPlaceholder, RoleColors } from '@wizardchat/core';
import { RoleDot } from '@/app/features/room/RoleBits';
import { shownRoleColor, userColor } from '@/app/features/room/roles';
import { appliedThemeColorsAtom } from '@/theme/appliedColors';

const PREVIEW_OTHER_NAME = 'Merlin';
const PREVIEW_OTHER_ID = '@merlin:wizardchat.org';

const mentionMarkdown = (name: string, userId: string) =>
  `[${name}](https://matrix.to/#/${userId})`;

interface PreviewMessageProps {
  layout: MessageLayout;
  isOwn: boolean;
  alignRight?: boolean;
  senderName: string;
  senderId?: string | null;
  senderAvatar?: string | null;
  html: string;
  time: string;
}

function PreviewMessage({
  layout,
  isOwn,
  alignRight,
  senderName,
  senderId,
  senderAvatar,
  html,
  time,
}: PreviewMessageProps) {
  const alwaysShowTime = useAtomValue(alwaysShowTimeAtom);
  const client = getMatrixClientOrNull();
  const roleColors = useAtomValue(roleColorsAtom);
  const theme = useAtomValue(appliedThemeColorsAtom);
  const roleColor = isOwn
    ? undefined
    : shownRoleColor({ color: null, defaultRole: 'admin' }, theme);
  const senderColor =
    roleColors === 'names'
      ? roleColor
      : roleColors === 'user'
        ? userColor(senderId ?? senderName, theme)
        : undefined;
  const senderDot = roleColors === 'dot' ? roleColor : undefined;
  const contentClass =
    layout === 'classic'
      ? isOwn
        ? timelineCss.msgContentClassicOwn
        : timelineCss.msgContentClassic
      : timelineCss.msgContent;

  if (layout === 'compact') {
    return (
      <div className={timelineCss.msgRowCompact}>
        <div className={timelineCss.msgHoverRegion}>
          <div className={timelineCss.compactBody}>
            <div className={timelineCss.compactLine}>
              <span className={timelineCss.compactHeader}>
                <span className={timelineCss.compactTime}>{time}</span>
                <span className={css.previewSender} style={{ color: senderColor }}>
                  <RoleDot color={senderDot} />
                  {senderName}
                </span>
              </span>
              <div className={timelineCss.compactText}>
                <span dangerouslySetInnerHTML={{ __html: html }} />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={timelineCss.msgRow}>
      <div className={timelineCss.msgHoverRegion}>
        {!alignRight && (
          <div className={timelineCss.msgAvatarCol}>
            <Avatar
              name={senderName}
              id={senderId}
              mxcUrl={senderAvatar}
              client={client}
              size="sm"
              placeholder="logo"
            />
          </div>
        )}
        <div
          className={
            alignRight
              ? `${timelineCss.msgBody} ${timelineCss.msgBodyOwnRight}`
              : timelineCss.msgBody
          }
        >
          <div className={timelineCss.msgMeta}>
            {!alignRight && (
              <span className={css.previewSender} style={{ color: senderColor }}>
                <RoleDot color={senderDot} />
                {senderName}
              </span>
            )}
            <span className={alwaysShowTime ? timelineCss.msgTimeShown : timelineCss.msgTime}>
              {time}
            </span>
          </div>
          <div className={contentClass}>
            <span dangerouslySetInnerHTML={{ __html: html }} />
          </div>
        </div>
      </div>
    </div>
  );
}

function ChatPreview({
  layout,
  alignOwnRight,
  prettifyLinks,
}: {
  layout: MessageLayout;
  alignOwnRight: boolean;
  prettifyLinks: boolean;
}) {
  const { t } = useTranslation();
  const timeFormat = useTimeFormat();
  const client = getMatrixClientOrNull();
  const myId = client?.userId() ?? undefined;
  const { data: me } = useProfile(myId);
  const myName = me?.displayName || myId || '';

  const otherHtml = useMemo(
    () =>
      markdownToHtml(
        t('settings.appearance.previewOtherMessage', {
          mention: mentionMarkdown(myName || 'You', myId ?? '@you:wizardchat.org'),
        }),
        myId,
        true,
        prettifyLinks
      ),
    [t, myId, myName, prettifyLinks]
  );
  const ownHtml = useMemo(
    () =>
      markdownToHtml(
        t('settings.appearance.previewOwnMessage', {
          mention: mentionMarkdown(PREVIEW_OTHER_NAME, PREVIEW_OTHER_ID),
        }),
        myId,
        true,
        prettifyLinks
      ),
    [t, myId, prettifyLinks]
  );

  const time = (offsetMin: number) => timeFormat.time(Date.now() - offsetMin * 60_000);

  return (
    <div className={css.preview} aria-hidden="true" onClickCapture={(e) => e.preventDefault()}>
      <PreviewMessage
        layout={layout}
        isOwn={false}
        senderName={PREVIEW_OTHER_NAME}
        html={otherHtml}
        time={time(2)}
      />
      <PreviewMessage
        layout={layout}
        isOwn
        alignRight={layout === 'classic' && alignOwnRight}
        senderName={myName}
        senderId={myId}
        senderAvatar={me?.avatarUrl}
        html={ownHtml}
        time={time(1)}
      />
    </div>
  );
}

export function Appearance() {
  const { t } = useTranslation();
  const theme = useAtomValue(themeAtom);
  const [layout, setLayout] = useAtom(messageLayoutAtom);
  const [alignOwnRight, setAlignOwnRight] = useAtom(alignOwnRightAtom);
  const [prettifyLinks, setPrettifyLinks] = useAtom(prettifyLinksAtom);
  const [markdown, setMarkdown] = useAtom(markdownAtom);
  const [showRoomAvatars, setShowRoomAvatars] = useAtom(showRoomAvatarsAtom);
  const [showSpaceAvatars, setShowSpaceAvatars] = useAtom(showSpaceAvatarsAtom);
  const [avatarPlaceholder, setAvatarPlaceholder] = useAtom(avatarPlaceholderAtom);
  const [showLastMessage, setShowLastMessage] = useAtom(showLastMessageAtom);
  const [mergeHomeAndDms, setMergeHomeAndDms] = useAtom(mergeHomeAndDmsAtom);
  const [showPresenceDots, setShowPresenceDots] = useAtom(showPresenceDotsAtom);
  const [showCallUsers, setShowCallUsers] = useAtom(showCallUsersAtom);
  const [roomListTree, setRoomListTree] = useAtom(roomListTreeAtom);
  const [roleColors, setRoleColors] = useAtom(roleColorsAtom);
  const [groupImages, setGroupImages] = useAtom(groupImagesAtom);
  const [largeEmoji, setLargeEmoji] = useAtom(largeEmojiAtom);
  const [emoticonsToEmoji, setEmoticonsToEmoji] = useAtom(emoticonsToEmojiAtom);
  const [showJoinLeave, setShowJoinLeave] = useAtom(showJoinLeaveAtom);
  const [alwaysShowTime, setAlwaysShowTime] = useAtom(alwaysShowTimeAtom);
  const [showProfileChanges, setShowProfileChanges] = useAtom(showProfileChangesAtom);
  const [themedAppIcon, setThemedAppIcon] = useAtom(themedAppIconAtom);
  const [chatFontSize, setChatFontSize] = useAtom(chatFontSizeAtom);
  const [chatDensity, setChatDensity] = useAtom(chatDensityAtom);
  const [uiZoom, setUiZoom] = useAtom(uiZoomAtom);
  const themeHasIcon = hasThemedLogo(theme);

  return (
    <div>
      <h2 className={layoutCss.panelTitle}>{t('settings.appearance.title')}</h2>

      <div className={layoutCss.section}>
        <ChatPreview layout={layout} alignOwnRight={alignOwnRight} prettifyLinks={prettifyLinks} />

        <ThemeModeControl />
        <ThemeSlotPicker mode="light" />
        <ThemeSlotPicker mode="dark" />
        <CustomThemes />
        <ToggleRow
          label={t('settings.appearance.themedAppIcon')}
          checked={themeHasIcon && themedAppIcon}
          disabled={!themeHasIcon}
          onChange={setThemedAppIcon}
        />
      </div>

      <div className={layoutCss.divider} />

      <div className={layoutCss.section}>
        <h3 className={layoutCss.sectionTitle}>{t('settings.appearance.chat')}</h3>
        <div className={layoutCss.settingRow}>
          <div className={layoutCss.settingInfo}>
            <span className={layoutCss.settingLabel}>{t('settings.appearance.messageLayout')}</span>
          </div>
          <Select<MessageLayout>
            aria-label={t('settings.appearance.messageLayout')}
            value={layout}
            options={[
              { value: 'modern', label: t('settings.appearance.modern') },
              { value: 'classic', label: t('settings.appearance.classic') },
              { value: 'compact', label: t('settings.appearance.compact') },
            ]}
            onChange={setLayout}
          />
        </div>
        {layout === 'classic' && (
          <ToggleRow
            label={t('settings.appearance.alignOwnRight')}
            checked={alignOwnRight}
            onChange={setAlignOwnRight}
          />
        )}

        <div className={layoutCss.settingRow}>
          <div className={layoutCss.settingInfo}>
            <span className={layoutCss.settingLabel}>{t('settings.appearance.textSize')}</span>
          </div>
          <Slider
            value={chatFontSize}
            stops={CHAT_FONT_SIZES}
            defaultValue={DEFAULT_CHAT_FONT_SIZE}
            onChange={setChatFontSize}
            onDoubleClick={() => setChatFontSize(DEFAULT_CHAT_FONT_SIZE)}
            aria-label={t('settings.appearance.textSize')}
          />
        </div>

        <div className={layoutCss.settingRow}>
          <div className={layoutCss.settingInfo}>
            <span className={layoutCss.settingLabel}>{t('settings.appearance.density')}</span>
          </div>
          <Select<ChatDensity>
            aria-label={t('settings.appearance.density')}
            value={chatDensity}
            options={[
              { value: 'compact', label: t('settings.appearance.compact') },
              { value: 'default', label: t('settings.appearance.densityDefault') },
              { value: 'spacious', label: t('settings.appearance.densitySpacious') },
            ]}
            onChange={setChatDensity}
          />
        </div>

        <div className={layoutCss.settingRow}>
          <div className={layoutCss.settingInfo}>
            <span className={layoutCss.settingLabel}>{t('settings.appearance.roleColors')}</span>
          </div>
          <Select<RoleColors>
            aria-label={t('settings.appearance.roleColors')}
            value={roleColors}
            options={[
              { value: 'names', label: t('settings.appearance.roleColorsNames') },
              { value: 'dot', label: t('settings.appearance.roleColorsDot') },
              { value: 'user', label: t('settings.appearance.roleColorsUser') },
              { value: 'off', label: t('settings.appearance.roleColorsOff') },
            ]}
            onChange={setRoleColors}
          />
        </div>
        <div className={layoutCss.settingRow}>
          <div className={layoutCss.settingInfo}>
            <span className={layoutCss.settingLabel}>
              {t('settings.appearance.avatarPlaceholder')}
            </span>
          </div>
          <Select<AvatarPlaceholder>
            aria-label={t('settings.appearance.avatarPlaceholder')}
            value={avatarPlaceholder}
            options={[
              { value: 'hat', label: t('settings.appearance.avatarPlaceholderHat') },
              { value: 'letter', label: t('settings.appearance.avatarPlaceholderLetter') },
            ]}
            onChange={setAvatarPlaceholder}
          />
        </div>
        <ToggleRow
          label={t('settings.appearance.groupImages')}
          description={t('settings.appearance.groupImagesNote')}
          checked={groupImages}
          onChange={setGroupImages}
        />
        <ToggleRow
          label={t('settings.appearance.largeEmoji')}
          checked={largeEmoji}
          onChange={setLargeEmoji}
        />
        <ToggleRow
          label={t('settings.appearance.prettifyLinks')}
          checked={prettifyLinks}
          onChange={setPrettifyLinks}
        />
        {layout !== 'compact' && (
          <ToggleRow
            label={t('settings.appearance.alwaysShowTime')}
            checked={alwaysShowTime}
            onChange={setAlwaysShowTime}
          />
        )}
        <ToggleRow
          label={t('settings.appearance.showJoinLeave')}
          checked={showJoinLeave}
          onChange={setShowJoinLeave}
        />
        <ToggleRow
          label={t('settings.appearance.showProfileChanges')}
          checked={showProfileChanges}
          onChange={setShowProfileChanges}
        />
        <ToggleRow
          label={t('settings.appearance.markdown')}
          description={t('settings.appearance.markdownNote')}
          checked={markdown}
          onChange={setMarkdown}
        />
        <ToggleRow
          label={t('settings.appearance.emoticonsToEmoji')}
          description={t('settings.appearance.emoticonsToEmojiNote')}
          checked={emoticonsToEmoji}
          onChange={setEmoticonsToEmoji}
        />
      </div>

      <div className={layoutCss.divider} />

      <div className={layoutCss.section}>
        <h3 className={layoutCss.sectionTitle}>{t('settings.appearance.interface')}</h3>
        <div className={layoutCss.settingRow}>
          <div className={layoutCss.settingInfo}>
            <span className={layoutCss.settingLabel}>{t('settings.appearance.uiZoom')}</span>
            <span className={layoutCss.settingNote}>{t('settings.appearance.uiZoomNote')}</span>
          </div>
          <Slider
            value={uiZoom}
            stops={UI_ZOOM_LEVELS}
            defaultValue={DEFAULT_UI_ZOOM}
            format={(value) => `${value}%`}
            onChange={setUiZoom}
            onDoubleClick={() => setUiZoom(DEFAULT_UI_ZOOM)}
            aria-label={t('settings.appearance.uiZoom')}
          />
        </div>

        <ToggleRow
          label={t('settings.appearance.showRoomAvatars')}
          checked={showRoomAvatars}
          onChange={setShowRoomAvatars}
        />
        <ToggleRow
          label={t('settings.appearance.showSpaceAvatars')}
          checked={showSpaceAvatars}
          onChange={setShowSpaceAvatars}
        />
        <ToggleRow
          label={t('settings.appearance.showLastMessage')}
          checked={showLastMessage}
          onChange={setShowLastMessage}
        />
        <ToggleRow
          label={t('settings.appearance.mergeHomeAndDms')}
          checked={mergeHomeAndDms}
          onChange={setMergeHomeAndDms}
        />
        <ToggleRow
          label={t('settings.appearance.showPresenceDots')}
          description={t('settings.appearance.showPresenceDotsNote')}
          checked={showPresenceDots}
          onChange={setShowPresenceDots}
        />
        <ToggleRow
          label={t('settings.appearance.showCallUsers')}
          description={t('settings.appearance.showCallUsersNote')}
          checked={showCallUsers}
          onChange={setShowCallUsers}
        />
        <ToggleRow
          label={t('settings.appearance.roomListTree')}
          checked={roomListTree}
          onChange={setRoomListTree}
        />
      </div>
    </div>
  );
}
