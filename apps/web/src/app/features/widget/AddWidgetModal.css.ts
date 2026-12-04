import { style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';

export const intro = style({
  margin: 0,
  fontSize: vars.font.size.md,
  color: vars.color.textMuted,
});

export const grid = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
  gap: '8px',
});

export const card = style({
  display: 'flex',
  alignItems: 'center',
  gap: '12px',
  padding: '12px',
  textAlign: 'start',
  backgroundColor: vars.color.bgSecondary,
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.md,
  color: vars.color.textPrimary,
  cursor: 'pointer',
  ':hover': { backgroundColor: vars.color.bgHover },
  ':focus-visible': { outline: `2px solid ${vars.color.accent}`, outlineOffset: '1px' },
});

export const cardIcon = style({
  width: '36px',
  height: '36px',
  borderRadius: vars.radius.sm,
  backgroundColor: vars.color.bgTertiary,
  color: vars.color.accent,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
});

export const cardText = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '2px',
  minWidth: 0,
  flex: 1,
});

export const cardName = style({
  fontSize: vars.font.size.md,
  fontWeight: 600,
});

export const cardDescription = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
});

export const cardCaret = style({
  color: vars.color.textMuted,
  flexShrink: 0,
});

export const or = style({
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  margin: '14px 0',
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
  '::before': { content: '""', flex: 1, height: '1px', backgroundColor: vars.color.border },
  '::after': { content: '""', flex: 1, height: '1px', backgroundColor: vars.color.border },
});

export const customList = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
});

export const customCard = style({
  display: 'flex',
  alignItems: 'center',
  gap: '12px',
  width: '100%',
  padding: '12px 14px',
  textAlign: 'start',
  background: 'transparent',
  border: `1px dashed ${vars.color.border}`,
  borderRadius: vars.radius.md,
  color: vars.color.textMuted,
  cursor: 'pointer',
  ':hover': {
    backgroundColor: vars.color.bgHover,
    color: vars.color.textPrimary,
    borderColor: vars.color.textMuted,
  },
  ':focus-visible': { outline: `2px solid ${vars.color.accent}`, outlineOffset: '1px' },
});

export const privacy = style({
  margin: '16px 0 0',
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
});

export const form = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '12px',
});

export const error = style({
  margin: 0,
  fontSize: vars.font.size.sm,
  color: vars.color.danger,
});
