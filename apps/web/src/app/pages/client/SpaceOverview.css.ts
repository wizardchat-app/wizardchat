import { globalStyle, style, keyframes } from '@vanilla-extract/css';
import { laneCentred } from '@/theme/scrollbar';
import { vars } from '@/theme/vars.css';
import { roomTypeBadge } from './ChatListItem.css';

export const container = style({
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  overflow: 'hidden',
});

export const pageScroll = style({
  flex: 1,
  ...laneCentred,
  minHeight: 0,
  position: 'relative',
});

export const pageContent = style({
  display: 'flex',
  flexDirection: 'column',
  minHeight: '100%',
  paddingBlock: '24px',
  paddingInline: 'max(16px, min(150px, calc((100% - 700px) / 2)))',
});

export const path = style({
  position: 'absolute',
  top: '8px',
  insetInlineStart: '8px',
  maxWidth: 'calc(100% - 16px)',
});

export const pathList = style({
  display: 'flex',
  alignItems: 'center',
  margin: 0,
  padding: 0,
  listStyle: 'none',
});

export const pathItem = style({
  display: 'flex',
  alignItems: 'center',
  minWidth: 0,
});

export const pathMore = style([pathItem, { flexShrink: 0 }]);

export const pathButton = style({
  minWidth: 0,
  selectors: { [`${pathItem} > &`]: { flexShrink: 1 } },
});

export const pathLabel = style({
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const pathCaret = style({
  flexShrink: 0,
  color: vars.color.textMuted,
});

export const pathCurrent = style([
  pathLabel,
  {
    padding: '0 12px',
    fontSize: vars.font.size.sm,
    fontWeight: 500,
    color: vars.color.textPrimary,
  },
]);

export const viewBar = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  paddingBottom: '4px',
  paddingInlineEnd: '10px',
});

export const spaceHeader = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  textAlign: 'center',
  gap: '12px',
  marginBottom: '32px',
  padding: '16px 0',
});

export const spaceInfo = style({
  textAlign: 'center',
  maxWidth: '100%',
});

export const spaceName = style({
  fontSize: vars.font.size.xl,
  fontWeight: 700,
  color: vars.color.textPrimary,
  margin: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  maxWidth: '100%',
});

export const spaceTopic = style({
  fontSize: vars.font.size.sm,
  lineHeight: 1.5,
  color: vars.color.textMuted,
  marginTop: '4px',
  maxHeight: '200px',
  ...laneCentred,
});

globalStyle(`${spaceTopic} > :is(ul, ol)`, {
  width: 'fit-content',
  marginInline: 'auto',
  textAlign: 'start',
});

export const spaceMeta = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
  marginTop: '4px',
});

export const errorBanner = style({
  margin: '8px 16px',
  padding: '10px 14px',
  borderRadius: vars.radius.sm,
  backgroundColor: `color-mix(in srgb, ${vars.color.error} 12%, transparent)`,
  color: vars.color.error,
  fontSize: vars.font.size.sm,
  textAlign: 'center',
  wordBreak: 'break-word',
});

export const spaceActions = style({
  display: 'flex',
  gap: '8px',
  flexShrink: 0,
  alignItems: 'center',
});

export const badgedAvatar = style({
  position: 'relative',
  display: 'inline-flex',
  flexShrink: 0,
  marginInlineEnd: '4px',
});

export const typeBadge = style([
  roomTypeBadge,
  { width: '16px', height: '16px', insetInlineEnd: '-5px', bottom: '-5px' },
]);

export const roomRowDivider = style({
  width: '1px',
  height: '20px',
  backgroundColor: vars.color.border,
  flexShrink: 0,
  marginInlineStart: '4px',
});

export const roomRowActions = style({
  display: 'flex',
  gap: '4px',
  flexShrink: 0,
  alignItems: 'center',
});

export const roomInfo = style({
  flex: 1,
  minWidth: 0,
});

export const roomName = style({
  fontSize: vars.font.size.md,
  fontWeight: 500,
  color: vars.color.textPrimary,
  display: 'flex',
  alignItems: 'center',
  gap: '5px',
  overflow: 'hidden',
});

export const roomMeta = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
  display: 'flex',
  alignItems: 'center',
  gap: '5px',
  overflow: 'hidden',
  marginTop: '1px',
});

export const metaDivider = style({
  width: '2px',
  height: '2px',
  borderRadius: '50%',
  backgroundColor: vars.color.textMuted,
  flexShrink: 0,
  opacity: 0.5,
});

export const roomTopicText = style({
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
});

export const memberCount = style({
  display: 'flex',
  alignItems: 'center',
  gap: '3px',
  flexShrink: 0,
});

export const noPreviewScreen = style({
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '14px',
  padding: '0 32px',
  textAlign: 'center',
});

export const noPreviewText = style({
  color: vars.color.textMuted,
  fontSize: vars.font.size.md,
  maxWidth: '320px',
});

const skeletonPulseKeyframes = keyframes({
  '0%': { opacity: 0.6 },
  '50%': { opacity: 1 },
  '100%': { opacity: 0.6 },
});

export const skeletonPulse = style({
  animation: `${skeletonPulseKeyframes} 1.4s ease-in-out infinite`,
});

const revealKeyframes = keyframes({
  '0%': { opacity: 0, transform: 'translateY(4px)' },
  '100%': { opacity: 1, transform: 'translateY(0)' },
});

const reveal = style({ animation: `${revealKeyframes} 0.22s ease` });

export const skeletonHeader = style([
  skeletonPulse,
  {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '12px',
    marginBottom: '32px',
    padding: '16px 0',
  },
]);

export const skeletonAvatarCircle = style({
  width: '64px',
  height: '64px',
  borderRadius: '50%',
  backgroundColor: vars.color.bgTertiary,
});

export const skeletonLine = style({
  height: '14px',
  borderRadius: vars.radius.sm,
  backgroundColor: vars.color.bgTertiary,
});

export const skeletonLineWide = style([skeletonLine, { width: '180px' }]);
export const skeletonLineShort = style([skeletonLine, { width: '120px' }]);

export const skeletonActions = style({
  display: 'flex',
  gap: '8px',
  marginTop: '4px',
});

export const skeletonButton = style({
  width: '80px',
  height: '30px',
  borderRadius: vars.radius.sm,
  backgroundColor: vars.color.bgTertiary,
});

export const skeletonSectionRow = style([
  skeletonPulse,
  {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '4px',
    marginBottom: '6px',
  },
]);

export const skeletonRoomRow = style([
  skeletonPulse,
  {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    paddingBlock: '6px',
    paddingInline: '32px 10px',
    borderRadius: vars.radius.md,
  },
]);

export const skeletonRoomBtn = style({
  width: '28px',
  height: '28px',
  borderRadius: vars.radius.sm,
  backgroundColor: vars.color.bgTertiary,
  flexShrink: 0,
});

export const skeletonRoomAvatar = style({
  width: '28px',
  height: '28px',
  borderRadius: '50%',
  backgroundColor: vars.color.bgTertiary,
  flexShrink: 0,
});

export const skeletonRoomInfo = style({
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  gap: '3px',
});

export const skeletonRoomName = style({
  height: '10px',
  width: '140px',
  borderRadius: vars.radius.sm,
  backgroundColor: vars.color.bgTertiary,
});

export const skeletonRoomMeta = style({
  height: '8px',
  width: '80px',
  borderRadius: vars.radius.sm,
  backgroundColor: vars.color.bgTertiary,
});

export const spaceLoadingList = style([
  reveal,
  {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    padding: '2px 0 4px',
  },
]);

export const sectionLabel = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  minHeight: '32px',
  marginTop: '8px',
  paddingInline: '4px 10px',
  color: vars.color.textMuted,
  fontSize: vars.font.size.sm,
  fontWeight: 600,
  letterSpacing: '0.02em',
});

export const sectionLabelButton = style({
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  flex: 1,
  marginInline: '-4px -10px',
  paddingBlock: '1px',
  paddingInline: '4px 10px',
  border: 'none',
  borderRadius: vars.radius.sm,
  backgroundColor: 'transparent',
  color: 'inherit',
  font: 'inherit',
  letterSpacing: 'inherit',
  cursor: 'pointer',
  ':hover': { backgroundColor: vars.color.bgHover, color: vars.color.textPrimary },
  ':focus-visible': { outline: `1px solid ${vars.color.accent}`, outlineOffset: '-1px' },
});

export const spaceSectionChevronButton = style({
  flexShrink: 0,
  width: '20px',
  height: '22px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 0,
  background: 'none',
  border: 'none',
  color: vars.color.textMuted,
  cursor: 'pointer',
  userSelect: 'none',
  borderRadius: vars.radius.sm,
  selectors: {
    '&:hover': {
      color: vars.color.textPrimary,
    },
    '&:focus-visible': {
      outline: `1px solid ${vars.color.accent}`,
      outlineOffset: '1px',
    },
  },
});

export const spaceSectionChevron = style({
  flexShrink: 0,
  color: vars.color.textMuted,
  transition: 'transform 0.15s ease',
});

export const spaceSectionChevronClosed = style({
  transform: 'rotate(-90deg)',
});

export const spaceSectionTitle = style({
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  textAlign: 'start',
});

export const spaceSectionName = style({
  fontSize: vars.font.size.md,
  fontWeight: 600,
  color: vars.color.textPrimary,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const spaceSectionActions = style({
  display: 'flex',
  gap: '4px',
  flexShrink: 0,
  alignItems: 'center',
});

export const suggestedBadge = style({
  display: 'inline-flex',
  alignItems: 'center',
  color: vars.color.success,
});
