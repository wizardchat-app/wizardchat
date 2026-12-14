import { atom } from 'jotai';
import { vars as tokens } from '@wizardchat/design-tokens';
import { vars } from './vars.css';

export interface AppliedThemeColors {
  background: string;
  founder: string;
  admin: string;
  moderator: string;
  avatar: string[];
}

export const appliedThemeColorsAtom = atom<AppliedThemeColors | null>(null);

const cssVar = (ref: string) => ref.replace(/^var\((--[^)]+)\)$/, '$1');

export function readAppliedThemeColors(root: HTMLElement): AppliedThemeColors {
  const style = getComputedStyle(root);
  const read = (ref: string) => style.getPropertyValue(cssVar(ref)).trim().toLowerCase();
  return {
    background: read(tokens.color.bg.app),
    founder: read(tokens.color.role.founder),
    admin: read(tokens.color.role.admin),
    moderator: read(tokens.color.role.moderator),
    avatar: vars.avatar.map(read),
  };
}
