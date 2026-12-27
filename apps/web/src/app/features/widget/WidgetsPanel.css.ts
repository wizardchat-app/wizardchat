import { style } from '@vanilla-extract/css';
import { laneInset } from '@/theme/scrollbar';
import { vars } from '@/theme/vars.css';

export const headerAction = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '24px',
  height: '24px',
  padding: 0,
  border: 'none',
  borderRadius: vars.radius.sm,
  background: 'transparent',
  color: vars.color.textMuted,
  cursor: 'pointer',
  flexShrink: 0,
  ':hover': {
    backgroundColor: vars.color.bgHover,
    color: vars.color.textPrimary,
  },
});

export const body = style({
  position: 'relative',
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
});

export const list = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
  paddingBlock: '8px',
  ...laneInset('8px'),
  overflowY: 'auto',
});

export const item = style({
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  padding: '8px',
  border: 'none',
  borderRadius: vars.radius.md,
  background: 'transparent',
  color: vars.color.textPrimary,
  textAlign: 'start',
  cursor: 'pointer',
  ':hover': { backgroundColor: vars.color.bgHover },
  ':focus-visible': { outline: `2px solid ${vars.color.accent}`, outlineOffset: '-2px' },
});

export const itemIcon = style({
  width: '32px',
  height: '32px',
  borderRadius: vars.radius.sm,
  backgroundColor: vars.color.bgTertiary,
  color: vars.color.accent,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
});

export const itemText = style({
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
});

export const itemName = style({
  fontSize: vars.font.size.md,
  fontWeight: 600,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const itemHost = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const frame = style({
  flex: 1,
  width: '100%',
  minHeight: 0,
  border: 'none',
  backgroundColor: vars.color.bgPrimary,
});

export const blankHint = style({
  margin: 0,
  padding: '6px 12px',
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
  borderTop: `1px solid ${vars.color.border}`,
  flexShrink: 0,
});

export const permissionIntro = style({
  margin: '0 0 12px',
  fontSize: vars.font.size.md,
  color: vars.color.textMuted,
});

export const permissionList = style({
  listStyle: 'none',
  margin: '0 0 12px',
  padding: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
});

export const permissionRow = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '12px',
  fontSize: vars.font.size.md,
  color: vars.color.textPrimary,
  wordBreak: 'break-word',
});

export const consent = style({
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '14px',
  paddingBlock: '24px',
  ...laneInset('24px'),
  textAlign: 'center',
  overflowY: 'auto',
});

export const consentTitle = style({
  margin: 0,
  fontSize: vars.font.size.md,
  fontWeight: 600,
  color: vars.color.textPrimary,
});

export const consentName = style({
  margin: 0,
  fontSize: vars.font.size.xl,
  fontWeight: 700,
  color: vars.color.textPrimary,
});

export const consentUser = style({
  margin: '2px 0 0',
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
});

export const consentBody = style({
  margin: 0,
  maxWidth: '340px',
  fontSize: vars.font.size.md,
  lineHeight: 1.5,
  color: vars.color.textMuted,
});

export const frameLoading = style({
  position: 'absolute',
  inset: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  backgroundColor: vars.color.bgPrimary,
  pointerEvents: 'none',
});
