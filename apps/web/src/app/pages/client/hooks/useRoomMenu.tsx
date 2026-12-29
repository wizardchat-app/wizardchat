import { useCallback } from 'react';
import { useAtomValue, useSetAtom, useStore } from 'jotai';
import { useTranslation } from 'react-i18next';
import {
  GearIcon,
  UserPlusIcon,
  EnvelopeSimpleOpenIcon,
  EnvelopeSimpleIcon,
  ChatTextIcon,
  BellIcon,
  BellSimpleIcon,
  BellRingingIcon,
  BellSlashIcon,
  LinkSimpleIcon,
  StarIcon,
  FolderSimpleIcon,
  FolderSimplePlusIcon,
  FolderSimpleMinusIcon,
} from '@phosphor-icons/react';
import { SignOutIcon } from '@/app/components/icons/directional';
import {
  roomSettingsRoomIdAtom,
  favouriteRoomsAtom,
  currentSpaceIdAtom,
  sidebarViewAtom,
} from '@/app/store/atoms';
import { sendReadReceiptsAtom } from '@/app/store/atoms/settings';
import { HOME_SPACE, getRoomSectionTag } from '@/app/features/room/roomSections';
import type { ContextMenuItem } from '@/app/features/contextMenu/contextMenuAtom';
import { usePrompt } from '@/app/hooks/usePrompt';
import { useToast } from '@/app/hooks/useToast';
import { useRoomNotifLevel } from '@/app/hooks/useRoomNotifLevel';
import type { NotifLevel } from '@/app/hooks/useNotifications';
import { getMatrixClientOrNull } from '@/client/initMatrix';
import { roomSectionsAtom, roomTagNamesAtom, useRoom } from '@/app/data';
import { getErrorMessage } from '@/util/error';
import { makeRoomPermalink } from '@/util/matrix';
import { roomCanMarkRead } from '@/util/mentions';
import { markRoomAsRead } from '../markAsRead';
import { useRoomActions } from './useRoomActions';

function notifMenuItems(
  level: NotifLevel,
  setLevel: (level: NotifLevel) => void,
  t: (key: string) => string
) {
  const options: { value: NotifLevel; label: string; icon: React.ReactNode }[] = [
    { value: 'default', label: t('room.notifications.default'), icon: <BellIcon size={16} /> },
    { value: 'all', label: t('room.notifications.all'), icon: <BellRingingIcon size={16} /> },
    {
      value: 'mentions',
      label: t('room.notifications.mentions'),
      icon: <BellSimpleIcon size={16} />,
    },
    { value: 'mute', label: t('room.notifications.mute'), icon: <BellSlashIcon size={16} /> },
  ];
  return options.map((opt) => ({
    label: opt.label,
    icon: opt.icon,
    checked: level === opt.value,
    onClick: () => setLevel(opt.value),
  }));
}

function notifMenuItem(
  level: NotifLevel,
  setLevel: (level: NotifLevel) => void,
  t: (key: string) => string
) {
  return {
    label: t('settings.notifications.title'),
    icon: <BellIcon size={16} />,
    submenu: notifMenuItems(level, setLevel, t),
    onClick: () => {},
  };
}

function useOrganizeMenu(roomId: string) {
  const { t } = useTranslation();
  const toast = useToast();
  const favourite = useAtomValue(favouriteRoomsAtom).has(roomId);
  const sidebarView = useAtomValue(sidebarViewAtom);
  const currentSpaceId = useAtomValue(currentSpaceIdAtom);
  const prompt = usePrompt();
  const store = useStore();
  const client = getMatrixClientOrNull();

  const favouriteItem = useCallback(
    (): ContextMenuItem => ({
      label: favourite ? t('room.removeFavourite') : t('room.addFavourite'),
      icon: <StarIcon size={16} weight={favourite ? 'fill' : 'regular'} />,
      onClick: async () => {
        if (!client) return;
        try {
          if (!favourite) await client.setRoomSection(roomId, null);
          await client.setFavourite(roomId, !favourite);
        } catch (err) {
          toast.error(t('common.error', { error: getErrorMessage(err) }));
        }
      },
    }),
    [client, roomId, favourite, toast, t]
  );

  const sectionItem = useCallback((): ContextMenuItem => {
    const sections = store.get(roomSectionsAtom);
    const current = getRoomSectionTag(store.get(roomTagNamesAtom).get(roomId), sections);
    const fail = (err: unknown) => toast.error(t('common.error', { error: getErrorMessage(err) }));
    const move = (tag: string | null) => {
      if (client) client.setRoomSection(roomId, tag).catch(fail);
    };
    const context = sidebarView === 'space' && currentSpaceId ? currentSpaceId : HOME_SPACE;
    return {
      label: t('room.sections.moveTo'),
      icon: <FolderSimpleIcon size={16} />,
      onClick: () => {},
      submenu: [
        ...sections.map((sec) => ({
          label: sec.name,
          checked: sec.tag === current,
          onClick: () => move(sec.tag === current ? null : sec.tag),
        })),
        ...(sections.length > 0 ? [{ divider: true, label: '', onClick: () => {} }] : []),
        {
          label: t('room.sections.new'),
          icon: <FolderSimplePlusIcon size={16} />,
          onClick: async () => {
            const name = (await prompt({ title: t('room.sections.new') }))?.trim();
            if (!name || !client) return;
            client
              .createRoomSection(name, context)
              .then((tag) => client.setRoomSection(roomId, tag))
              .catch(fail);
          },
        },
        ...(current
          ? [
              {
                label: t('room.sections.remove'),
                icon: <FolderSimpleMinusIcon size={16} />,
                onClick: () => move(null),
              },
            ]
          : []),
      ],
    };
  }, [client, store, roomId, sidebarView, currentSpaceId, prompt, toast, t]);

  return { favouriteItem, sectionItem };
}

const DIVIDER: ContextMenuItem = { divider: true, label: '', onClick: () => {} };

interface RoomMenuOptions {
  name: string;
  isDm: boolean;
  /** Offer favourites and sections */
  organize: boolean;
  onOpenChat?: () => void;
}

/** The menu of a joined room or direct chat, in the room list and the room header */
export function useRoomMenu(
  roomId: string,
  { name, isDm, organize, onOpenChat }: RoomMenuOptions
): () => ContextMenuItem[] {
  const { t } = useTranslation();
  const roomActions = useRoomActions();
  const setRoomSettings = useSetAtom(roomSettingsRoomIdAtom);
  const sendReadReceipts = useAtomValue(sendReadReceiptsAtom);
  const { level, setLevel } = useRoomNotifLevel(roomId);
  const client = getMatrixClientOrNull();
  const room = useRoom(roomId);
  const { favouriteItem, sectionItem } = useOrganizeMenu(roomId);

  return () => {
    if (!room) return [];
    return [
      ...(onOpenChat
        ? [{ label: t('room.openChat'), icon: <ChatTextIcon size={16} />, onClick: onOpenChat }]
        : []),
      roomCanMarkRead(room)
        ? {
            label: t('common.markRead'),
            icon: <EnvelopeSimpleOpenIcon size={16} />,
            onClick: () => {
              if (client) void markRoomAsRead(client, roomId, sendReadReceipts);
            },
          }
        : {
            label: t('nav.markAsUnread'),
            icon: <EnvelopeSimpleIcon size={16} />,
            onClick: () => {
              client?.setMarkedUnread(roomId, true).catch(() => {});
            },
          },
      DIVIDER,
      ...(organize ? [favouriteItem(), sectionItem()] : []),
      ...(isDm
        ? []
        : [
            ...(organize ? [DIVIDER] : []),
            {
              label: t('common.invite'),
              icon: <UserPlusIcon size={16} />,
              onClick: () => roomActions.inviteToRoom({ roomId, name, isSpace: false }),
            },
            {
              label: t('common.copyLink'),
              icon: <LinkSimpleIcon size={16} />,
              onClick: () => {
                navigator.clipboard.writeText(makeRoomPermalink(room)).catch(() => {});
              },
            },
          ]),
      {
        label: t('common.settings'),
        icon: <GearIcon size={16} />,
        onClick: () => setRoomSettings(roomId),
      },
      DIVIDER,
      notifMenuItem(level, setLevel, t),
      DIVIDER,
      {
        label: isDm ? t('room.dm.leaveDm') : t('room.leaveRoom'),
        icon: <SignOutIcon size={16} />,
        danger: true,
        onClick: () => roomActions.leaveRoom(roomId, name),
      },
    ];
  };
}
