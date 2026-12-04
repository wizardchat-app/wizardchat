import { style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';

export const overlay = style({
  position: 'fixed',
  inset: 0,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '16px',
  backgroundColor: vars.color.bgPrimary,
  padding: '2rem',
});

export const errorBox = style({
  maxWidth: '480px',
  textAlign: 'center',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: '12px',
});

export const heading = style({
  fontSize: vars.font.size.lg,
  fontWeight: 600,
  color: vars.color.textPrimary,
  margin: 0,
});

export const message = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
  fontFamily: 'monospace',
  backgroundColor: vars.color.bgTertiary,
  padding: '8px 12px',
  borderRadius: vars.radius.sm,
  wordBreak: 'break-word',
  maxWidth: '100%',
});

export const refreshBtn = style({
  padding: '8px 20px',
  borderRadius: vars.radius.md,
  border: 'none',
  cursor: 'pointer',
  fontWeight: 600,
  fontSize: vars.font.size.md,
  backgroundColor: vars.color.accent,
  color: vars.color.onAccent,
  ':hover': {
    backgroundColor: vars.color.accentHover,
  },
});
