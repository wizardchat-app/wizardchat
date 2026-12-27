import { style } from '@vanilla-extract/css';
import { laneInset } from '@/theme/scrollbar';
import { vars } from '@/theme/vars.css';

export const header = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
});

export const tabs = style({
  display: 'flex',
  gap: '2px',
  padding: '2px',
  borderRadius: vars.radius.md,
  backgroundColor: vars.color.bgTertiary,
});

export const tab = style({
  padding: '2px 10px',
  border: 'none',
  borderRadius: vars.radius.sm,
  background: 'transparent',
  color: vars.color.textMuted,
  fontSize: vars.font.size.sm,
  fontWeight: 600,
  cursor: 'pointer',
  ':hover': {
    color: vars.color.textPrimary,
  },
  ':disabled': {
    cursor: 'default',
    opacity: 0.5,
  },
});

export const tabActive = style([
  tab,
  {
    color: vars.color.textPrimary,
    backgroundColor: vars.color.bgPrimary,
  },
]);

export const preview = style({
  minHeight: '80px',
  maxHeight: '240px',
  overflowY: 'auto',
  paddingBlock: '9px',
  ...laneInset('12px'),
  borderRadius: vars.radius.sm,
  border: `1px solid ${vars.color.border}`,
  backgroundColor: vars.color.bgInput,
  fontSize: vars.font.size.md,
  lineHeight: 1.5,
  color: vars.color.textPrimary,
  overflowWrap: 'break-word',
  wordBreak: 'break-word',
});

export const previewEmpty = style({
  color: vars.color.textMuted,
});

export const formattedTopic = style({
  overflowWrap: 'break-word',
  wordBreak: 'break-word',
});

export const profileInfo = style({
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: '8px',
  minWidth: 0,
});

export const profileName = style({
  margin: 0,
  fontSize: vars.font.size.lg,
  fontWeight: 700,
  color: vars.color.textPrimary,
  overflowWrap: 'anywhere',
});

export const profileTopic = style({
  fontSize: vars.font.size.md,
  lineHeight: 1.5,
  color: vars.color.textPrimary,
  alignSelf: 'stretch',
});

export const editIcon = style({
  marginInlineEnd: '6px',
  verticalAlign: '-2px',
});
