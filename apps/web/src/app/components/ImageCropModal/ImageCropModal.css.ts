import { style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';

export const body = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: '12px',
});

export const stage = style({
  position: 'relative',
  overflow: 'hidden',
  borderRadius: vars.radius.md,
  backgroundColor: vars.color.bgPrimary,
  cursor: 'grab',
  touchAction: 'none',
  userSelect: 'none',
  selectors: {
    '&:active': { cursor: 'grabbing' },
  },
});

export const image = style({
  position: 'absolute',
  top: 0,
  left: 0, // eslint-disable-line rtl/logical-properties -- crop offsets are physical px
  maxWidth: 'none',
  pointerEvents: 'none',
});

const mask = style({
  position: 'absolute',
  pointerEvents: 'none',
  boxSizing: 'border-box',
  boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.6)',
  border: '2px solid rgba(255, 255, 255, 0.85)',
});

export const maskCircle = style([mask, { borderRadius: '50%' }]);

export const maskRounded = style([mask, { borderRadius: '22%' }]);

export const hint = style({
  margin: 0,
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
});

export const zoomRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  width: '100%',
  maxWidth: '280px',
});

export const zoomButton = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  width: '28px',
  height: '28px',
  border: 'none',
  borderRadius: '50%',
  background: 'transparent',
  color: vars.color.textMuted,
  cursor: 'pointer',
  selectors: {
    '&:hover': { color: vars.color.textPrimary, backgroundColor: vars.color.bgHover },
  },
});
