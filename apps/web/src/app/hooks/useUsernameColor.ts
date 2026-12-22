import { useMemo } from 'react';
import { useAtomValue } from 'jotai';
import type { MemberRole, RoomRoles } from '@wizardchat/core';
import { roleColorsAtom } from '@/app/store/atoms/settings';
import { useRoomRoles } from '@/app/data';
import { roleOf, shownRoleColor, userColor } from '@/app/features/room/roles';
import { appliedThemeColorsAtom } from '@/theme/appliedColors';

export type NameColor = (userId: string | null | undefined, colorId?: string) => string | undefined;

export interface RoleColors {
  roles: RoomRoles | undefined;
  roleOf: (userId: string) => MemberRole | undefined;
  colorOf: (userId: string | null | undefined) => string | undefined;
  nameColor: NameColor;
  dotColor: (userId: string | null | undefined) => string | undefined;
}

export function useRoleColors(roomId: string | null | undefined): RoleColors {
  const mode = useAtomValue(roleColorsAtom);
  const theme = useAtomValue(appliedThemeColorsAtom);
  const { data: roles } = useRoomRoles(roomId);
  return useMemo(() => {
    const cache = new Map<string, string | undefined>();
    const colorOf = (userId: string | null | undefined) => {
      if (!userId || !roles) return undefined;
      if (!cache.has(userId)) {
        const role = roleOf(roles, userId);
        cache.set(userId, role ? shownRoleColor(role, theme) : undefined);
      }
      return cache.get(userId);
    };
    return {
      roles,
      roleOf: (userId: string) => roleOf(roles, userId),
      colorOf,
      nameColor: (userId, colorId = userId ?? undefined) => {
        if (mode === 'names') return colorOf(userId);
        if (mode === 'user' && colorId) return userColor(colorId, theme);
        return undefined;
      },
      dotColor: (userId) => (mode === 'dot' ? colorOf(userId) : undefined),
    };
  }, [roles, theme, mode]);
}

export function useUsernameColor(roomId: string | null | undefined): NameColor {
  return useRoleColors(roomId).nameColor;
}
