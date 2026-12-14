import type { DefaultRole, MemberRole, RoleTag, RoomRoles } from '@wizardchat/core';
import type { AppliedThemeColors } from '@/theme/appliedColors';
import { readableOn } from '@/theme/contrast';
import { avatarColorIndex } from '@/app/components/Avatar/avatarHue';

type Translate = (key: string, options?: Record<string, unknown>) => string;

const DEFAULT_ROLE_LABELS: Record<DefaultRole, string> = {
  founder: 'room.members.founder',
  admin: 'room.members.admin',
  moderator: 'room.members.moderator',
  member: 'room.members.member',
};

export function roleOf(roles: RoomRoles | undefined, userId: string): MemberRole | undefined {
  if (!roles) return undefined;
  return roles.users.find((u) => u.userId === userId)?.role ?? roles.defaultRole;
}

export function tagName(tag: Pick<RoleTag, 'name' | 'defaultRole'>, t: Translate): string | null {
  if (tag.name) return tag.name;
  return tag.defaultRole ? t(DEFAULT_ROLE_LABELS[tag.defaultRole]) : null;
}

export function roleLabel(role: MemberRole, t: Translate): string {
  const base = tagName(role, t);
  if (!base) return t('room.members.levelFallback', { level: role.level ?? '∞' });
  if (role.exact || role.level === null) return base;
  return t('room.members.roleAtLevel', { role: base, level: role.level });
}

export function rawRoleColor(
  role: Pick<MemberRole, 'color' | 'defaultRole'>,
  theme: AppliedThemeColors | null
): string | undefined {
  if (role.color) return role.color;
  if (!theme) return undefined;
  switch (role.defaultRole) {
    case 'founder':
      return theme.founder;
    case 'admin':
      return theme.admin;
    case 'moderator':
      return theme.moderator;
    default:
      return undefined;
  }
}

export function shownRoleColor(
  role: Pick<MemberRole, 'color' | 'defaultRole'>,
  theme: AppliedThemeColors | null
): string | undefined {
  const raw = rawRoleColor(role, theme);
  if (!raw) return undefined;
  return theme ? readableOn(raw, theme.background) : raw;
}

export function userColor(userId: string, theme: AppliedThemeColors | null): string | undefined {
  const raw = theme?.avatar[avatarColorIndex(userId)];
  return raw && theme ? readableOn(raw, theme.background) : undefined;
}

export const tagKey = (level: number | null) => (level === null ? 'founder' : String(level));

export function roleForLevel(roles: RoomRoles, level: number | null): MemberRole {
  const from = (tag: RoleTag, exact: boolean): MemberRole => ({
    level,
    name: tag.name,
    defaultRole: tag.defaultRole,
    exact,
    color: tag.color,
    icon: exact ? tag.icon : null,
  });
  if (level === null) {
    const founder = roles.tags.find((tag) => tag.level === null);
    return founder
      ? from(founder, true)
      : { level, name: null, defaultRole: 'founder', exact: true, color: null, icon: null };
  }
  const exact = roles.tags.find((tag) => tag.level === level);
  if (exact) return from(exact, true);
  const lower = roles.tags
    .filter((tag) => tag.level !== null && tag.level < level)
    .sort((a, b) => (b.level ?? 0) - (a.level ?? 0))[0];
  return lower
    ? from(lower, false)
    : { level, name: null, defaultRole: null, exact: false, color: null, icon: null };
}
