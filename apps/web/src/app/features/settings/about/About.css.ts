import { style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';
import { fast } from '@/theme/animations.css';

export const hero = style({
  display: 'flex',
  alignItems: 'center',
  gap: '18px',
  paddingBottom: '20px',
  marginBottom: '20px',
  borderBottom: `1px solid ${vars.color.border}`,
});

export const heroInfo = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: '10px',
});

export const nameRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
});

export const appName = style({
  fontSize: vars.font.size.xxl,
  fontWeight: 700,
  lineHeight: 1.2,
  color: vars.color.textPrimary,
});

export const versionTag = style({
  fontSize: vars.font.size.sm,
  fontWeight: 600,
  padding: '2px 8px',
  borderRadius: vars.radius.sm,
  backgroundColor: vars.color.bgTertiary,
  border: `1px solid ${vars.color.border}`,
  color: vars.color.textMuted,
});

export const heroActions = style({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '10px',
});

export const sourceBtn = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '8px',
  padding: '6px 14px',
  borderRadius: vars.radius.sm,
  border: `1px solid ${vars.color.border}`,
  backgroundColor: vars.color.bgTertiary,
  color: vars.color.textPrimary,
  cursor: 'pointer',
  textDecoration: 'none',
  fontFamily: vars.font.body,
  fontSize: vars.font.size.sm,
  fontWeight: 500,
  whiteSpace: 'nowrap',
  transition: `border-color ${fast}, background-color ${fast}`,
  ':hover': { borderColor: vars.color.accent, textDecoration: 'none' },
});

export const downloadBtn = style([
  sourceBtn,
  {
    backgroundColor: vars.color.accent,
    borderColor: vars.color.accent,
    color: vars.color.onAccent,
    selectors: {
      '&:hover': {
        backgroundColor: vars.color.accentHover,
        borderColor: vars.color.accentHover,
      },
    },
  },
]);

export const donateBtn = style([
  sourceBtn,
  {
    color: vars.color.danger,
    selectors: {
      '&:hover': {
        borderColor: vars.color.danger,
      },
    },
  },
]);

export const credits = style({
  display: 'flex',
  flexDirection: 'column',
  margin: '0 -12px',
});

export const credit = style({
  display: 'flex',
  alignItems: 'center',
  gap: '12px',
  padding: '8px 12px',
  borderRadius: vars.radius.sm,
  color: vars.color.textMuted,
  textDecoration: 'none',
  transition: `background-color ${fast}`,
  ':hover': { backgroundColor: vars.color.bgTertiary, textDecoration: 'none' },
  ':focus-visible': { outline: `2px solid ${vars.color.accent}`, outlineOffset: '-2px' },
});

export const creditText = style({
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: '2px',
});

export const creditName = style({
  fontSize: vars.font.size.md,
  fontWeight: 500,
  color: vars.color.textPrimary,
});

export const creditDetails = style({ fontSize: vars.font.size.sm });

export const creditIcon = style({ flexShrink: 0 });

export const soundsBtn = style([
  credit,
  {
    border: 'none',
    background: 'none',
    cursor: 'pointer',
    font: 'inherit',
    fontSize: vars.font.size.md,
    fontWeight: 500,
    color: vars.color.textPrimary,
    gap: '8px',
  },
]);

export const footerLinks = style({
  display: 'flex',
  flexWrap: 'wrap',
  gap: '6px 20px',
  marginTop: '28px',
  paddingTop: '16px',
  borderTop: `1px solid ${vars.color.border}`,
});

export const footerLink = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  padding: 0,
  border: 'none',
  background: 'none',
  color: vars.color.textMuted,
  font: 'inherit',
  fontSize: vars.font.size.sm,
  textDecoration: 'none',
  cursor: 'pointer',
  transition: `color ${fast}`,
  ':hover': { color: vars.color.textPrimary },
});
