import type { Placement } from '@floating-ui/dom';

export const isRtl = () => document.documentElement.dir === 'rtl';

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
