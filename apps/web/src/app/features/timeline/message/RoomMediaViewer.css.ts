import { style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';

export const strip = style({
  position: 'fixed',
  bottom: 0,
  insetInlineStart: 0,
  insetInlineEnd: 0,
  display: 'flex',
  alignItems: 'center',
  gap: '4px',
  paddingBlock: '10px',
  paddingInline: 'calc(50% - 24px)',
  overflowX: 'auto',
  overflowY: 'hidden',
  backgroundColor: 'rgba(0,0,0,0.6)',
  zIndex: 8001,
  touchAction: 'pan-x',
  scrollbarWidth: 'none',
  overscrollBehavior: 'contain',
  '::-webkit-scrollbar': {
    display: 'none',
  },
});

export const thumb = style({
  position: 'relative',
  flexShrink: 0,
  width: '48px',
  height: '48px',
  padding: 0,
  border: 'none',
  borderRadius: vars.radius.sm,
  overflow: 'hidden',
  backgroundColor: 'rgba(255,255,255,0.12)',
  color: '#fff',
  cursor: 'pointer',
  opacity: 0.55,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  ':hover': {
    opacity: 0.85,
  },
  '::after': {
    content: '""',
    position: 'absolute',
    inset: 0,
    borderRadius: 'inherit',
    pointerEvents: 'none',
  },
});

export const thumbCurrent = style({
  opacity: 1,
  ':hover': {
    opacity: 1,
  },
  '::after': {
    boxShadow: 'inset 0 0 0 2px #fff',
  },
});

export const thumbImg = style({
  width: '100%',
  height: '100%',
  objectFit: 'cover',
  userSelect: 'none',
  pointerEvents: 'none',
});

export const videoBadge = style({
  position: 'absolute',
  bottom: '3px',
  insetInlineStart: '3px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '16px',
  height: '16px',
  borderRadius: '50%',
  backgroundColor: 'rgba(0,0,0,0.6)',
  color: '#fff',
  pointerEvents: 'none',
});
