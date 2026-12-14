import { useMemo } from 'react';
import { useAtomValue } from 'jotai';
import type { MemberRole, RoomRoles } from '@wizardchat/core';
import { roleColorsAtom } from '@/app/store/atoms/settings';
import { useRoomRoles } from '@/app/data';
import { roleOf, shownRoleColor, userColor } from '@/app/features/room/roles';
import { appliedThemeColorsAtom } from '@/theme/appliedColors';

export interface RoleColors {
  roles: RoomRoles | undefined;
  roleOf: (userId: string) => MemberRole | undefined;
  colorOf: (userId: string | null | undefined) => string | undefined;
  nameColor: (userId: string | null | undefined) => string | undefined;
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
      nameColor: (userId) => {
        if (mode === 'names') return colorOf(userId);
        if (mode === 'user' && userId) return userColor(userId, theme);
        return undefined;
      },
      dotColor: (userId) => (mode === 'dot' ? colorOf(userId) : undefined),
    };
  }, [roles, theme, mode]);
}

export function useUsernameColor(
  roomId: string | null | undefined
): (userId: string | null | undefined) => string | undefined {
  return useRoleColors(roomId).nameColor;
}
