import { style, keyframes } from '@vanilla-extract/css';
import { backdrop } from '@/theme/backdrop';
import { besideLaneRows, laneRows, rowGapEnd } from '@/theme/scrollbar';
import { vars } from '@/theme/vars.css';
import { uiSize, uiZoom } from '@/theme/uiDensity';
import { fast } from '@/theme/animations.css';
import { ROOM_LIST_WIDTH_DEFAULT, ROOM_LIST_WIDTH_MIN } from '@/const/panelWidths';

export const roomListPanel = style({
  width: `${ROOM_LIST_WIDTH_DEFAULT}px`,
  position: 'relative',
  ...backdrop('primary'),
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  borderInlineEnd: `1px solid ${vars.color.border}`,
  flexShrink: 1,
  minWidth: `${ROOM_LIST_WIDTH_MIN}px`,
});

export const roomHeader = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '12px 12px 8px',
  fontWeight: 700,
  fontSize: vars.font.size.md,
  color: vars.color.textMuted,
  letterSpacing: '0.04em',
  borderBottom: `1px solid ${vars.color.border}`,
});

export const roomHeaderTitle = style({
  flex: '0 1 auto',
  minWidth: 0,
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  margin: '-4px 0',
  marginInlineEnd: '4px',
  padding: '4px 6px',
  marginInlineStart: '-6px',
  border: 'none',
  borderRadius: vars.radius.sm,
  background: 'none',
  color: 'inherit',
  font: 'inherit',
  letterSpacing: 'inherit',
  textAlign: 'start',
  cursor: 'pointer',
  selectors: {
    '&:hover, &[aria-expanded="true"]': {
      backgroundColor: vars.color.bgHover,
      color: vars.color.textPrimary,
    },
  },
});

export const roomHeaderLabel = style({
  margin: 0,
  fontSize: 'inherit',
  fontWeight: 'inherit',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
});

export const roomHeaderChevron = style({
  flexShrink: 0,
  transition: 'transform 150ms ease',
  selectors: {
    [`${roomHeaderTitle}[aria-expanded="true"] &`]: { transform: 'rotate(180deg)' },
  },
});

export const roomHeaderActions = style({
  display: 'flex',
  gap: '4px',
});

export const roomList = style({
  flex: 1,
  overflowY: 'auto',
  ...laneRows,
  paddingBlock: '2px',
  position: 'relative',
});

export const overviewNav = style({
  ...besideLaneRows,
  paddingBlock: '6px 2px',
});

export const overviewItem = style({
  width: `calc(100% - 4px - ${rowGapEnd})`,
  border: 'none',
  background: 'none',
  fontFamily: 'inherit',
  textAlign: 'start',
});

export const overviewIcon = style({
  backgroundColor: vars.color.bgTertiary,
});

const skeletonPulseKeyframes = keyframes({
  '0%': { opacity: 0.6 },
  '50%': { opacity: 1 },
  '100%': { opacity: 0.6 },
});

const skeletonPulse = style({
  animation: `${skeletonPulseKeyframes} 1.4s ease-in-out infinite`,
});

export const skeletonList = style({
  padding: '2px 8px',
});

export const skeletonRow = style([
  skeletonPulse,
  {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '5px 4px',
  },
]);

export const skeletonAvatar = style({
  width: '28px',
  height: '28px',
  borderRadius: '50%',
  backgroundColor: vars.color.bgTertiary,
  flexShrink: 0,
});

export const skeletonLines = style({
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
});

export const skeletonLine = style({
  height: '8px',
  borderRadius: vars.radius.sm,
  backgroundColor: vars.color.bgTertiary,
  width: '100%',
});

export const skeletonLineShort = style({
  height: '8px',
  borderRadius: vars.radius.sm,
  backgroundColor: vars.color.bgTertiary,
  width: '60%',
});

export const subspaceCategoryHeader = style({
  zoom: uiZoom,
  display: 'flex',
  alignItems: 'center',
  paddingBlock: '1px',
  paddingInline: '4px 8px',
  marginTop: '2px',
  borderRadius: vars.radius.sm,
  cursor: 'pointer',
  userSelect: 'none',
  width: '100%',
  background: 'none',
  border: 'none',
  color: vars.color.textMuted,
  fontSize: vars.font.size.sm,
  fontWeight: 600,
  letterSpacing: '0.02em',
  transition: `background-color ${fast}, color ${fast}`,
  selectors: {
    '&:hover': {
      backgroundColor: vars.color.bgHover,
      color: vars.color.textPrimary,
    },
  },
});

export const spaceCategoryHeader = style([
  subspaceCategoryHeader,
  {
    paddingBlock: `calc((${uiSize('roomRow')} - ${uiSize('roomAvatar')}) / 2)`,
    marginTop: 0,
    fontSize: vars.font.size.md,
    letterSpacing: 'normal',
    selectors: {
      '&[data-has-notif="true"]': {
        color: vars.color.textPrimary,
      },
    },
  },
]);

export const spaceAvatar = style({
  position: 'relative',
  width: uiSize('roomAvatar'),
  height: uiSize('roomAvatar'),
  flexShrink: 0,
  marginInlineEnd: '2px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
});

export const subspaceToggle = style({
  flex: 1,
  minWidth: 0,
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  padding: 0,
  background: 'none',
  border: 'none',
  color: 'inherit',
  font: 'inherit',
  letterSpacing: 'inherit',
  textAlign: 'start',
  cursor: 'pointer',
  userSelect: 'none',
  selectors: {
    '&:focus-visible': {
      outline: `1px solid ${vars.color.accent}`,
      outlineOffset: '1px',
      borderRadius: vars.radius.sm,
    },
  },
});

export const subspaceChevron = style({
  flexShrink: 0,
  transition: 'transform 0.15s ease',
  opacity: 0.7,
});

export const subspaceChevronClosed = style({
  transform: 'rotate(-90deg)',
});

export const subspaceName = style({
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  textAlign: 'start',
});

export const subspaceSpacer = style({
  flex: 1,
});

export const subspaceUnreadDot = style({
  width: '6px',
  height: '6px',
  borderRadius: '50%',
  backgroundColor: vars.color.accent,
  flexShrink: 0,
});

export const subspaceUnreadDotMention = style({
  width: '6px',
  height: '6px',
  borderRadius: '50%',
  backgroundColor: vars.color.danger,
  flexShrink: 0,
});

export const subspaceAddButton = style({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '0px',
  height: '18px',
  padding: 0,
  flexShrink: 0,
  overflow: 'hidden',
  background: 'none',
  border: 'none',
  cursor: 'pointer',
  color: vars.color.textMuted,
  opacity: 0,
  pointerEvents: 'none',
  transition: `color ${fast}, opacity ${fast}, width ${fast}, margin-left ${fast}`,
  selectors: {
    [`${subspaceCategoryHeader}:hover &`]: {
      width: '18px',
      marginInlineStart: '6px',
      opacity: '1',
      pointerEvents: 'auto',
    },
    '&:hover': {
      color: vars.color.textPrimary,
    },
    '&:focus-visible': {
      width: '18px',
      marginInlineStart: '6px',
      opacity: '1',
      pointerEvents: 'auto',
      outline: `1px solid ${vars.color.accent}`,
      outlineOffset: '1px',
      borderRadius: vars.radius.sm,
      color: vars.color.textPrimary,
    },
  },
  '@media': {
    '(pointer: coarse)': {
      width: '18px',
      marginInlineStart: '6px',
      opacity: '1',
      pointerEvents: 'auto',
    },
  },
});

export const bottomDock = style({
  position: 'relative',
  zIndex: 1,
  display: 'flex',
  flexDirection: 'column',
  flexShrink: 0,
  margin: '8px',
  marginInlineStart: '-56px',
  borderRadius: vars.radius.md,
  border: `1px solid ${vars.color.border}`,
  backgroundColor: vars.color.bgTertiary,
});
