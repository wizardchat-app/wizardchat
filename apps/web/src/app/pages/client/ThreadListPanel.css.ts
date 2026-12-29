import { style } from '@vanilla-extract/css';
import { laneInset } from '@/theme/scrollbar';
import { vars } from '@/theme/vars.css';
import { fast } from '@/theme/animations.css';
import { reactionChip } from '@/app/features/timeline/Timeline.css';
import { CARDS_INSET } from '@/const/panelWidths';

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

export const headerActionActive = style([
  headerAction,
  { color: vars.color.accent, ':hover': { color: vars.color.accent } },
]);

export const threadListTitle = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
});

export const threadTabs = style({
  display: 'flex',
  gap: '4px',
  borderBottom: `1px solid ${vars.color.border}`,
  flexShrink: 0,
});

export const threadTab = style({
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '6px',
  padding: '8px 6px',
  border: 'none',
  background: 'transparent',
  color: vars.color.textMuted,
  fontSize: vars.font.size.sm,
  fontWeight: 600,
  cursor: 'pointer',
  borderBottom: '2px solid transparent',
  marginBottom: '-1px',
  ':hover': {
    color: vars.color.textPrimary,
  },
});

export const threadTabActive = style([
  threadTab,
  {
    color: vars.color.textPrimary,
    borderBottom: `2px solid ${vars.color.accent}`,
  },
]);

export const threadMentionCount = style({
  minWidth: '16px',
  padding: '0 5px',
  borderRadius: vars.radius.md,
  backgroundColor: vars.color.danger,
  color: '#fff',
  fontSize: vars.font.size.xs,
  fontWeight: 700,
  lineHeight: '16px',
  textAlign: 'center',
});

export const threadListBody = style({
  flex: 1,
  overflowY: 'auto',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
});

export const threadCards = style([
  threadListBody,
  { gap: '10px', paddingBlock: '4px 16px', ...laneInset(CARDS_INSET) },
]);

export const threadGrid = style({
  flex: 1,
  minHeight: 0,
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
  gridAutoRows: 'max-content',
  gap: '12px',
  paddingBlock: '4px 16px',
  ...laneInset(CARDS_INSET),
});

export const threadSearch = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  padding: '12px',
  paddingInline: CARDS_INSET,
  flexShrink: 0,
});

export const threadListEmpty = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '32px 16px',
  color: vars.color.textMuted,
  fontSize: vars.font.size.sm,
  fontStyle: 'italic',
  flex: 1,
});

export const threadListError = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '12px',
  padding: '32px 16px',
  color: vars.color.textMuted,
  fontSize: vars.font.size.sm,
  flex: 1,
});

export const threadListItem = style({
  display: 'flex',
  gap: '10px',
  padding: '8px 12px',
  cursor: 'pointer',
  borderBottom: `1px solid ${vars.color.border}`,
  transition: 'background-color 0.15s ease',
  ':hover': {
    backgroundColor: vars.color.bgHover,
  },
});

export const threadItemContent = style({
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: '2px',
});

export const threadItemMeta = style({
  display: 'flex',
  alignItems: 'baseline',
  gap: '6px',
});

export const threadItemSender = style({
  maxWidth: '24ch',
  fontSize: vars.font.size.xs,
  fontWeight: 600,
  color: vars.color.textPrimary,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const threadItemTime = style({
  fontSize: vars.font.size.xs,
  color: vars.color.textMuted,
  flexShrink: 0,
  whiteSpace: 'nowrap',
});

export const threadItemTitle = style({
  flex: 1,
  minWidth: 0,
  fontSize: vars.font.size.md,
  fontWeight: 500,
  color: vars.color.textPrimary,
  lineHeight: '1.4',
  overflow: 'hidden',
  display: '-webkit-box',
  WebkitLineClamp: 1,
  WebkitBoxOrient: 'vertical',
  wordBreak: 'break-word',
});

export const threadItemTitleUnread = style([threadItemTitle, { fontWeight: 700 }]);

export const threadItemTitleAlone = style({ WebkitLineClamp: 2 });

export const threadItemDot = style({
  width: '8px',
  height: '8px',
  borderRadius: '50%',
  backgroundColor: vars.color.accent,
  flexShrink: 0,
});

export const threadItemDotDanger = style([threadItemDot, { backgroundColor: vars.color.danger }]);

export const threadItemPreview = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
  lineHeight: '1.4',
  overflow: 'hidden',
  display: '-webkit-box',
  WebkitLineClamp: 1,
  WebkitBoxOrient: 'vertical',
  wordBreak: 'break-word',
});

export const threadItemLatestName = style({ fontWeight: 600 });

export const threadCard = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
  flexShrink: 0,
  minWidth: 0,
  padding: '14px 16px',
  borderRadius: vars.radius.md,
  backgroundColor: vars.color.bgTertiary,
  border: `1px solid ${vars.color.border}`,
  transition: `border-color ${fast}`,
  cursor: 'pointer',
  ':hover': { borderColor: vars.color.accent },
  ':focus-visible': { outline: `2px solid ${vars.color.accent}`, outlineOffset: '1px' },
});

export const threadCardTitle = style({
  fontSize: vars.font.size.lg,
  fontWeight: 600,
  color: vars.color.textPrimary,
  lineHeight: '1.35',
  overflow: 'hidden',
  display: '-webkit-box',
  WebkitLineClamp: 2,
  WebkitBoxOrient: 'vertical',
  wordBreak: 'break-word',
});

export const threadCardTitleUnread = style([threadCardTitle, { fontWeight: 700 }]);

export const threadItemAuthor = style({
  flexShrink: 0,
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  minWidth: 0,
});

export const threadCardPreview = style([threadItemPreview, { WebkitLineClamp: 2 }]);

export const threadCardPreviewGrid = style([threadItemPreview, { WebkitLineClamp: 5 }]);

export const threadReactions = style({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '4px',
});

export const threadReactionChip = style([
  reactionChip,
  { backgroundColor: vars.color.bgSecondary },
]);

export const threadReactionAdd = style([
  threadReactionChip,
  {
    alignSelf: 'stretch',
    color: vars.color.textMuted,
    opacity: 0,
    ':focus-visible': { opacity: 1 },
    selectors: { [`${threadCard}:hover &`]: { opacity: 1 } },
    '@media': { '(pointer: coarse)': { opacity: 1 } },
  },
]);

export const threadReactionsMore = style({
  padding: '2px 6px',
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
});

export const threadCardFooter = style({
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  minHeight: '22px',
  marginTop: 'auto',
  paddingTop: '4px',
});

export const threadCardEnd = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  flexShrink: 0,
  marginInlineStart: 'auto',
});

export const threadItemLatest = style({
  flex: 1,
  minWidth: 0,
  fontSize: vars.font.size.xs,
  color: vars.color.textMuted,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const threadItemFooter = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  marginTop: '2px',
});

export const markReadButton = style({
  width: '22px',
  height: '22px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  border: 'none',
  borderRadius: '50%',
  background: 'transparent',
  color: vars.color.textMuted,
  cursor: 'pointer',
  padding: 0,
  flexShrink: 0,
  marginInlineStart: 'auto',
  ':hover': {
    backgroundColor: vars.color.bgHover,
    color: vars.color.textPrimary,
  },
});

export const threadItemReplyCount = style({
  fontSize: vars.font.size.xs,
  color: vars.color.textMuted,
  display: 'flex',
  alignItems: 'center',
  gap: '4px',
  flexShrink: 0,
});

export const newPostButton = style({ flexShrink: 0, whiteSpace: 'nowrap' });

export const forumToolbar = style([threadSearch, { flexWrap: 'wrap' }]);

export const forumSearch = style({ flex: '1 1 160px', minWidth: 0 });
