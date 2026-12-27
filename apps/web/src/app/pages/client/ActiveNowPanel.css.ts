import { style } from '@vanilla-extract/css';
import { backdrop } from '@/theme/backdrop';
import { laneInset } from '@/theme/scrollbar';
import { vars } from '@/theme/vars.css';

export const panel = style({
  width: '340px',
  flexShrink: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  ...backdrop('secondary'),
  borderInlineStart: `1px solid ${vars.color.border}`,
});

export const list = style({
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
  paddingBlock: '12px',
  ...laneInset('12px'),
});

export const card = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
  padding: '10px 12px',
  borderRadius: vars.radius.md,
  backgroundColor: vars.color.bgSecondary,
  border: `1px solid ${vars.color.border}`,
});

export const room = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '1px',
  minWidth: 0,
});

const ellipsis = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
} as const;

export const roomName = style({
  ...ellipsis,
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  fontSize: vars.font.size.md,
  fontWeight: 600,
  color: vars.color.textPrimary,
});

export const liveIcon = style({ color: vars.color.success, flexShrink: 0 });

export const roomNameText = style({ ...ellipsis, minWidth: 0 });

export const spaceName = style({
  ...ellipsis,
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
});

export const people = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
});

export const person = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  minWidth: 0,
  fontSize: vars.font.size.sm,
  color: vars.color.textSecondary,
});

export const personKnown = style([person, { color: vars.color.textPrimary }]);

export const personName = style({ ...ellipsis, minWidth: 0 });

export const more = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
  paddingInlineStart: '28px',
});
