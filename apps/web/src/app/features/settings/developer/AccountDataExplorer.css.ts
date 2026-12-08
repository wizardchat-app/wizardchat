import { style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';
import { fast } from '@/theme/animations.css';

export const panel = style({
  marginTop: '12px',
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.md,
  overflow: 'hidden',
});

export const toolbar = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '12px',
  paddingBlock: '8px',
  paddingInline: '12px 8px',
  backgroundColor: vars.color.bgTertiary,
  borderBottom: `1px solid ${vars.color.border}`,
});

export const count = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
});

export const list = style({
  display: 'flex',
  flexDirection: 'column',
  maxHeight: '320px',
  overflowY: 'auto',
});

export const row = style({
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  width: '100%',
  padding: '9px 12px',
  border: 'none',
  borderBottom: `1px solid ${vars.color.border}`,
  background: 'none',
  cursor: 'pointer',
  textAlign: 'start',
  color: vars.color.textPrimary,
  transition: `background-color ${fast}`,
  ':hover': { backgroundColor: vars.color.bgHover },
  selectors: {
    '&:last-child': { borderBottom: 'none' },
  },
});

export const rowType = style({
  flex: 1,
  minWidth: 0,
  fontSize: vars.font.size.sm,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const rowCaret = style({
  flexShrink: 0,
  color: vars.color.textMuted,
});

export const typeRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  minWidth: 0,
});

export const typeValue = style({
  flex: 1,
  minWidth: 0,
  fontSize: vars.font.size.sm,
  color: vars.color.textPrimary,
  overflowWrap: 'anywhere',
});

export const jsonEditor = style({
  fontFamily: 'monospace',
  fontSize: vars.font.size.sm,
  lineHeight: 1.45,
  whiteSpace: 'pre',
  resize: 'vertical',
});

export const rowNested = style({
  paddingInlineStart: '28px',
  backgroundColor: vars.color.bgSecondary,
});

export const jsonView = style({
  margin: 0,
  padding: '12px',
  maxHeight: '420px',
  overflow: 'auto',
  borderRadius: vars.radius.md,
  backgroundColor: vars.color.bgTertiary,
  border: `1px solid ${vars.color.border}`,
  fontFamily: 'monospace',
  fontSize: vars.font.size.sm,
  lineHeight: 1.45,
  color: vars.color.textPrimary,
  whiteSpace: 'pre',
  userSelect: 'text',
});
