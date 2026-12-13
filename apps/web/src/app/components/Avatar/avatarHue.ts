import { vars } from '@/theme/vars.css';

export function avatarColorIndex(key: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % vars.avatar.length;
}

export function avatarColor(id: string | null | undefined, name: string): string {
  return vars.avatar[avatarColorIndex(id || name || '?')];
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

const firstGrapheme = (text: string) =>
  graphemes.segment(text)[Symbol.iterator]().next().value?.segment;

export function avatarLetter(name: string): string {
  const first = firstGrapheme(name.replace(/^[\s@#!+]+/u, ''));
  if (!first) return '?';
  const upper = first.toUpperCase();
  return firstGrapheme(upper) === upper ? upper : first;
}
