import type { Placement } from '@floating-ui/dom';

export const isRtl = () => document.documentElement.dir === 'rtl';

const RTL_LETTER =
  /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;

export function runsAgainstPage(html: string): boolean {
  const letter = /\p{L}/u.exec(html.replace(/<[^>]*>|&[^;\s]+;/g, ''))?.[0];
  return letter !== undefined && RTL_LETTER.test(letter) !== isRtl();
}

export const inlineSign = () => (isRtl() ? -1 : 1);

export const inlineRatio = (clientX: number, rect: DOMRect) =>
  Math.max(0, Math.min(1, (isRtl() ? rect.right - clientX : clientX - rect.left) / rect.width));

const MIRRORED_SIDE = { left: 'right', right: 'left' } as const;

export function logicalPlacement<P extends Placement>(placement: P): P {
  if (!isRtl()) return placement;
  return placement.replace(
    /^(left|right)/,
    (side) => MIRRORED_SIDE[side as keyof typeof MIRRORED_SIDE]
  ) as P;
}
