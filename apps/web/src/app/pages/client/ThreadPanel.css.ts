import { style } from '@vanilla-extract/css';
import { backdrop } from '@/theme/backdrop';
import { laneFullRows, rowPadEnd } from '@/theme/scrollbar';
import { vars } from '@/theme/vars.css';
import {
  READING_INSET,
  THREAD_PANEL_WIDTH_DEFAULT,
  NARROW_PANE_WIDTH_MIN,
} from '@/const/panelWidths';

const base = {
  width: `${THREAD_PANEL_WIDTH_DEFAULT}px`,
  position: 'relative',
  ...backdrop('secondary'),
  borderInlineStart: `1px solid ${vars.color.border}`,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  flexShrink: 1,
  minWidth: `${NARROW_PANE_WIDTH_MIN}px`,
} as const;

export const threadPanel = style(base);

export const threadPanelOpen = style({
  ...base,
  flexShrink: 1,
  minWidth: `${NARROW_PANE_WIDTH_MIN}px`,
});

export const threadPanelExpanded = style({
  flexGrow: 1,
  borderInlineStart: 'none',
});

export const threadPanelHeader = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  padding: '12px',
  fontSize: vars.font.size.md,
  fontWeight: 700,
  color: vars.color.textMuted,
  letterSpacing: '0.04em',
  borderBottom: `1px solid ${vars.color.border}`,
  flexShrink: 0,
});

export const threadPanelTitle = style({
  fontSize: 'inherit',
  color: vars.color.textPrimary,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const threadPanelReplies = style({
  flex: '1 0 auto',
  whiteSpace: 'nowrap',
});

export const threadPanelDivider = style({
  width: '3px',
  height: '3px',
  borderRadius: '50%',
  backgroundColor: vars.color.textMuted,
  flexShrink: 0,
  opacity: 0.5,
});

export const threadPanelBack = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '24px',
  height: '24px',
  borderRadius: vars.radius.sm,
  border: 'none',
  backgroundColor: 'transparent',
  color: vars.color.textMuted,
  cursor: 'pointer',
  flexShrink: 0,
  ':hover': {
    backgroundColor: vars.color.bgHover,
    color: vars.color.textPrimary,
  },
});

export const threadPanelClose = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '24px',
  height: '24px',
  borderRadius: vars.radius.sm,
  border: 'none',
  backgroundColor: 'transparent',
  color: vars.color.textMuted,
  cursor: 'pointer',
  flexShrink: 0,
  ':hover': {
    backgroundColor: vars.color.bgHover,
    color: vars.color.textPrimary,
  },
});

export const threadReplyList = style({
  flex: 1,
  ...laneFullRows,
  display: 'flex',
  flexDirection: 'column',
  padding: '8px 0',
  minHeight: 0,
});

export const threadReplyListExpanded = style([threadReplyList, { paddingInline: READING_INSET }]);

export const dateSeparator = style({
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  paddingBlock: '12px 4px',
  paddingInline: `12px calc(${rowPadEnd} - 4px)`,
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
  fontWeight: 600,
  letterSpacing: '0.04em',
  '::before': { content: '""', flex: 1, height: '1px', backgroundColor: vars.color.border },
  '::after': { content: '""', flex: 1, height: '1px', backgroundColor: vars.color.border },
});

export const threadLoading = style({
  display: 'flex',
  flexDirection: 'column',
  paddingTop: '8px',
  flex: 1,
});

export const threadStartedBy = style({
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  padding: '4px 16px 0',
  color: vars.color.textMuted,
  fontSize: vars.font.size.sm,
});

export const threadStartedByName = style({
  font: 'inherit',
  fontWeight: 600,
  color: vars.color.textPrimary,
  background: 'none',
  border: 'none',
  padding: 0,
  cursor: 'pointer',
  ':hover': { textDecoration: 'underline' },
  ':focus-visible': {
    outline: `2px solid ${vars.color.accent}`,
    outlineOffset: '2px',
    borderRadius: vars.radius.xs,
  },
});

export const threadEmpty = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  paddingBlock: '32px',
  paddingInline: `16px ${rowPadEnd}`,
  color: vars.color.textMuted,
  fontSize: vars.font.size.sm,
  fontStyle: 'italic',
  flex: 1,
});

export const threadComposerBg = style({
  ...backdrop('secondary'),
});

export const threadComposerExpanded = style({
  ...backdrop('secondary'),
  paddingInline: `max(8px, ${READING_INSET})`,
});
