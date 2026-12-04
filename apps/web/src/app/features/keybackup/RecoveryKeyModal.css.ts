import { style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';

export const keyBox = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
  backgroundColor: vars.color.bgTertiary,
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.sm,
  padding: '10px 14px',
});

export const keyActions = style({
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  flexShrink: 0,
});

export const keyText = style({
  fontFamily: 'monospace',
  fontSize: vars.font.size.md,
  color: vars.color.textPrimary,
  wordBreak: 'break-all',
  flex: 1,
  userSelect: 'all',
});

export const alertIcon = style({
  marginTop: '2px',
  flexShrink: 0,
});

export const copyBtn = style({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '6px',
  flexShrink: 0,
  padding: '4px 10px',
  borderRadius: vars.radius.sm,
  fontSize: vars.font.size.sm,
  fontWeight: 500,
  cursor: 'pointer',
  border: `1px solid ${vars.color.border}`,
  backgroundColor: vars.color.bgSecondary,
  color: vars.color.textMuted,
  ':hover': { color: vars.color.textPrimary, borderColor: vars.color.accent },
});

export const downloadBtn = style([
  copyBtn,
  {
    ':hover': { color: vars.color.accent, borderColor: vars.color.accent },
  },
]);

const alertBase = style({
  borderRadius: vars.radius.sm,
  padding: '10px 14px',
  fontSize: vars.font.size.sm,
  display: 'flex',
  gap: '8px',
  alignItems: 'flex-start',
  lineHeight: '1.5',
});

export const alertWarning = style([
  alertBase,
  {
    backgroundColor: `color-mix(in srgb, ${vars.color.warning} 10%, transparent)`,
    border: `1px solid color-mix(in srgb, ${vars.color.warning} 45%, transparent)`,
    color: vars.color.warning,
  },
]);

export const alertDanger = style([
  alertBase,
  {
    backgroundColor: `color-mix(in srgb, ${vars.color.danger} 10%, transparent)`,
    border: `1px solid color-mix(in srgb, ${vars.color.danger} 45%, transparent)`,
    color: vars.color.danger,
  },
]);

export const hint = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
  lineHeight: '1.55',
});
