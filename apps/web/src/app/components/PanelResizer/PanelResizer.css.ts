import { style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';

export const handle = style({
  position: 'absolute',
  top: 0,
  bottom: 0,
  width: 6,
  cursor: 'col-resize',
  touchAction: 'none',
  userSelect: 'none',
  zIndex: 10,
  selectors: {
    '&::after': {
      content: '',
      position: 'absolute',
      top: 0,
      bottom: 0,
      width: 2,
      backgroundColor: vars.color.accent,
      opacity: 0,
      transition: 'opacity 120ms ease',
    },
    '&:hover::after': {
      opacity: 1,
    },
    '&[data-dragging="true"]::after': {
      opacity: 1,
    },
  },
});

export const handleStart = style({
  insetInlineStart: 0,
  selectors: { '&::after': { insetInlineStart: 0 } },
});

export const handleEnd = style({
  insetInlineEnd: 0,
  selectors: { '&::after': { insetInlineEnd: 0 } },
});

const ghostEase = '220ms cubic-bezier(0.2, 0, 0, 1)';

export const ghost = style({
  position: 'fixed',
  zIndex: 5000,
  borderRadius: vars.radius.md,
  border: `1px solid ${vars.color.accent}`,
  backgroundColor: `rgba(${vars.color.accentRgb}, 0.18)`,
  boxShadow: '0 8px 32px rgba(0, 0, 0, 0.3)',
  opacity: 0,
  pointerEvents: 'none',
  transition: `left ${ghostEase}, width ${ghostEase}, opacity ${ghostEase}`,
});

export const ghostOpen = style([ghost, { opacity: 1 }]);
