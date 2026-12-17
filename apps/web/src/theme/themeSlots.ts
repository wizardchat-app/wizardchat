import type { CustomTheme } from './customTheme';
import { LIGHT_THEMES, THEME_TOKENS } from './themeTokens';

export type ThemeMode = 'system' | 'light' | 'dark';
export type ColorMode = 'light' | 'dark';

export const BUILTIN_THEMES = [
  'Carbon',
  'Pewter',
  'Umbra',
  'Eclipse',
  'Cobalt',
  'Prism',
  'Parrot',
  'Hallow',
  'Garnet',
  'Ethereal',
  'Blossom',
  'Opaline',
  'Lapis',
] as const;
export type BuiltinTheme = (typeof BUILTIN_THEMES)[number];

export const DEFAULT_SLOTS: Record<ColorMode, BuiltinTheme> = { light: 'Ethereal', dark: 'Carbon' };

export const isBuiltinTheme = (value: string): value is BuiltinTheme =>
  (BUILTIN_THEMES as readonly string[]).includes(value) && value in THEME_TOKENS;

export const builtinMode = (theme: BuiltinTheme): ColorMode =>
  LIGHT_THEMES.has(theme) ? 'light' : 'dark';

export const builtinThemesOf = (mode: ColorMode) =>
  BUILTIN_THEMES.filter((theme) => builtinMode(theme) === mode);

export function resolveSlot(
  value: string | undefined,
  mode: ColorMode,
  customThemes: CustomTheme[]
): BuiltinTheme | CustomTheme {
  if (value && isBuiltinTheme(value)) return value;
  return customThemes.find((t) => t.id === value) ?? DEFAULT_SLOTS[mode];
}
