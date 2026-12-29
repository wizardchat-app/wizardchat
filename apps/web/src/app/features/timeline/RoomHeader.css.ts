import { style, keyframes } from '@vanilla-extract/css';
import { backdrop } from '@/theme/backdrop';
import { laneInset } from '@/theme/scrollbar';
import { vars } from '@/theme/vars.css';
import { fast } from '@/theme/animations.css';

export const ROOM_HEADER_HEIGHT = 49;

export const header = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  padding: '0 16px',
  height: `${ROOM_HEADER_HEIGHT}px`,
  flexShrink: 0,
  ...backdrop('secondary'),
  borderBottom: `1px solid ${vars.color.border}`,
  zIndex: 10,
});

export const nameContainer = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  flex: 1,
  minWidth: 0,
});

export const nameRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  maxWidth: '100%',
});

export const avatar = style({
  position: 'relative',
  display: 'flex',
  flexShrink: 0,
  marginInlineEnd: '4px',
});

export const typeBadge = style({
  position: 'absolute',
  insetInlineEnd: '-4px',
  bottom: '-4px',
  width: '16px',
  height: '16px',
  borderRadius: '50%',
  backgroundColor: vars.color.bgPrimary,
  color: vars.color.textMuted,
  border: `1px solid ${vars.color.border}`,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  pointerEvents: 'none',
});

export const status = style({
  display: 'flex',
  color: vars.color.textMuted,
  flexShrink: 0,
});

export const roomName = style({
  fontWeight: 700,
  fontSize: vars.font.size.md,
  color: vars.color.textPrimary,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
  lineHeight: 1.3,
});

export const topicTrigger = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  maxWidth: '100%',
  lineHeight: 1.3,
  textAlign: 'start',
  padding: 0,
  border: 'none',
  background: 'none',
  cursor: 'pointer',
  borderRadius: vars.radius.sm,
  transition: `color ${fast}, text-decoration-color ${fast}`,
  ':hover': {
    textDecoration: 'underline',
  },
  ':focus-visible': {
    outline: `2px solid ${vars.color.accent}`,
    outlineOffset: '1px',
  },
});

export const headerDivider = style({
  width: '1px',
  height: '20px',
  backgroundColor: vars.color.border,
  margin: '0 4px',
});

export const headerPanelButtons = style({
  display: 'flex',
  alignItems: 'center',
});

export const hideOnMobile = style({});

export const headerBtn = style({
  width: '32px',
  height: '32px',
  borderRadius: vars.radius.sm,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  border: 'none',
  color: vars.color.textMuted,
  fontSize: vars.font.size.md,
  flexShrink: 0,
  transition: `background-color ${fast}, color ${fast}`,
  ':disabled': {
    opacity: 0.35,
    cursor: 'not-allowed',
  },
  selectors: {
    '&:hover:not(:disabled)': {
      backgroundColor: vars.color.bgHover,
      color: vars.color.textPrimary,
    },
  },
});

export const headerBtnAnchor = style({
  display: 'flex',
  flexShrink: 0,
});

export const headerBtnActive = style([
  headerBtn,
  {
    color: vars.color.accent,
    selectors: {
      '&&:hover:not(:disabled)': {
        backgroundColor: vars.color.bgHover,
        color: vars.color.accent,
      },
    },
  },
]);

export const headerThreadIconWrap = style({
  position: 'relative',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
});

export const headerThreadDot = style({
  position: 'absolute',
  bottom: '-2px',
  insetInlineEnd: '-2px',
  width: '8px',
  height: '8px',
  borderRadius: '50%',
  backgroundColor: vars.color.accent,
  boxShadow: `0 0 0 2px ${vars.color.bgSecondary}`,
  pointerEvents: 'none',
});

export const headerThreadDotMention = style([
  headerThreadDot,
  { backgroundColor: vars.color.danger },
]);

export const searchBar = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  padding: '6px 16px',
  backgroundColor: vars.color.bgSecondary,
  borderBottom: `1px solid ${vars.color.border}`,
  flexShrink: 0,
});

const slideDown = keyframes({
  from: { opacity: 0, transform: 'translateY(-8px)' },
  to: { opacity: 1, transform: 'translateY(0)' },
});

export const topicPanel = style({
  position: 'absolute',
  top: `${ROOM_HEADER_HEIGHT}px`,
  insetInlineStart: 0,
  insetInlineEnd: 0,
  zIndex: 20,
  backgroundColor: vars.color.bgSecondary,
  borderBottom: `1px solid ${vars.color.border}`,
  animation: `${slideDown} ${fast} ease-out`,
  maxHeight: '200px',
  paddingBlock: '10px',
  ...laneInset('16px'),
});

export const topicPanelText = style({
  margin: 0,
  fontSize: vars.font.size.md,
  lineHeight: 1.5,
  color: vars.color.textPrimary,
  whiteSpace: 'normal',
  overflowWrap: 'break-word',
  wordBreak: 'break-word',
});

export const searchHighlight = style({
  backgroundColor: `rgba(${vars.color.accentRgb}, 0.35)`,
  borderRadius: vars.radius.xs,
  padding: '0 1px',
});

export const headerWrapper = style({
  position: 'relative',
  flexShrink: 0,
});
