import { IS_MAC } from '@/app/util/platform';

export function isModOnly(e: KeyboardEvent): boolean {
  return IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}

const NON_LATIN = /^(?!\p{Script=Latin})[\p{L}\p{M}]/u;

/** The key to compare a shortcut with. Layouts without Latin letters use the key's place on a US one. */
export function shortcutKey(e: Pick<KeyboardEvent, 'key' | 'code' | 'altKey'>): string {
  const key = e.key.toLowerCase();
  if (e.altKey) return key;
  // Cyrillic and Hebrew layouts have the full stop there
  if (e.code === 'Slash' && key === '.') return '/';
  if (!NON_LATIN.test(key)) return key;
  if (e.code === 'Semicolon') return ';';
  if (e.code === 'Slash') return '/';
  return /^Key([A-Z])$/.exec(e.code)?.[1]?.toLowerCase() ?? key;
}

export function isTextFieldTarget(e: KeyboardEvent): boolean {
  const target = e.target instanceof Element ? e.target : null;
  return !!target?.closest('input, textarea, select');
}

export function isEditableTarget(e: KeyboardEvent): boolean {
  const target = e.target instanceof Element ? e.target : null;
  return !!target?.closest('input, textarea, select, [contenteditable="true"]');
}
