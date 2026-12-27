import { style, styleVariants } from '@vanilla-extract/css';
import { laneInset } from '@/theme/scrollbar';
import { vars } from '@/theme/vars.css';
import { fadeIn, scaleIn, med } from '@/theme/animations.css';

export const overlay = style({
  position: 'fixed',
  inset: 0,
  backgroundColor: 'rgba(0,0,0,0.6)',
  zIndex: 7500,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding:
    'calc(24px + env(safe-area-inset-top)) calc(24px + env(safe-area-inset-right)) calc(24px + env(safe-area-inset-bottom)) calc(24px + env(safe-area-inset-left))',
  animation: `${fadeIn} ${med} ease`,
});

const panelBase = style({
  backgroundColor: vars.color.bgSecondary,
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.md,
  display: 'flex',
  flexDirection: 'column',
  maxHeight: '90vh',
  overflow: 'hidden',
  width: '100%',
  willChange: 'transform',
  backfaceVisibility: 'hidden',
  animation: `${scaleIn} ${med} ease`,
});

export const panel = style([panelBase, { outline: 'none' }]);

export const panelPrimary = style({
  backgroundColor: vars.color.bgPrimary,
});

export const sizes = styleVariants({
  sm: { maxWidth: '380px' },
  md: { maxWidth: '460px' },
  lg: { maxWidth: '520px' },
  xl: { maxWidth: '640px' },
  xxl: { maxWidth: '960px' },
});

export const header = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '16px 20px',
  borderBottom: `1px solid ${vars.color.border}`,
  flexShrink: 0,
});

export const title = style({
  fontSize: vars.font.size.lg,
  fontWeight: 700,
  color: vars.color.textPrimary,
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
});

export const titleGroup = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '2px',
  minWidth: 0,
});

export const subtitle = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
});

export const titleIcon = style({
  display: 'flex',
  alignItems: 'center',
  color: vars.color.accent,
});

export const body = style({
  paddingBlock: '20px',
  ...laneInset('24px'),
  display: 'flex',
  flexDirection: 'column',
  gap: '14px',
  overflowY: 'auto',
  flex: 1,
  minHeight: 0,
});

export const footer = style({
  display: 'flex',
  justifyContent: 'flex-end',
  gap: '8px',
  padding: '12px 24px 20px',
  flexShrink: 0,
});

export const dialogMessage = style({
  color: vars.color.textMuted,
  fontSize: vars.font.size.md,
  margin: 0,
});
