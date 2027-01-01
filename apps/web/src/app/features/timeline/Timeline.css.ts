import { style, keyframes, globalStyle } from '@vanilla-extract/css';
import { backdrop } from '@/theme/backdrop';
import { laneFullRows, laneOutset, rowPadEnd } from '@/theme/scrollbar';
import { vars } from '@/theme/vars.css';
import { chatSize, chatSpace } from './chatDisplay';
import { TOUCH_FIRST_QUERY } from '@/theme/uiDensity';
import { fast, fadeInUp, scaleIn } from '@/theme/animations.css';
import { TYPING_INDICATOR_BAND_HEIGHT } from './composer/TypingIndicator.css';
import { vars as tokens } from '@wizardchat/design-tokens';
import { formattedTopic } from '../room/roomsettings/TopicEditor.css';

const TEXT_COLUMN_START = '64px';

export const timelineContainer = style({
  flex: 1,
  ...backdrop('secondary'),
  ...laneFullRows,
  overflowX: 'hidden',
  overflowAnchor: 'none',
});

export const timelineBody = style({
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'flex-end',
  minHeight: '100%',
  padding: `8px 0 ${TYPING_INDICATOR_BAND_HEIGHT}px`,
});

// On the timeline body in Classic: what the app reports sits in the middle, what people send doesn't
export const centeredSystemRows = style({});

export const timelineIntro = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '12px',
  paddingBlock: '40px 32px',
  paddingInline: `16px ${rowPadEnd}`,
  flexShrink: 0,
});

export const timelinePlaceholder = style({
  display: 'flex',
  flexDirection: 'column',
  flexShrink: 0,
});

const shimmer = keyframes({
  '0%': { backgroundPosition: '-400px 0' },
  '100%': { backgroundPosition: '400px 0' },
});

const pulse = keyframes({
  '0%': { opacity: 0.6 },
  '50%': { opacity: 1 },
  '100%': { opacity: 0.6 },
});

export const skeletonRow = style({
  display: 'flex',
  alignItems: 'flex-start',
  gap: '12px',
  paddingBlock: '8px',
  paddingInline: `16px ${rowPadEnd}`,
  flexShrink: 0,
});

export const skeletonRowPaused = style({});

globalStyle(`${skeletonRowPaused} *`, { animationPlayState: 'paused' });

export const skeletonAvatar = style({
  width: '36px',
  height: '36px',
  borderRadius: '50%',
  flexShrink: 0,
  backgroundImage: `linear-gradient(90deg, ${vars.color.bgTertiary} 25%, ${vars.color.bgHover} 50%, ${vars.color.bgTertiary} 75%)`,
  backgroundSize: '800px 100%',
  animationName: shimmer,
  animationDuration: '1.4s',
  animationTimingFunction: 'linear',
  animationIterationCount: 'infinite',
});

export const skeletonLines = style({
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
  paddingTop: '4px',
});

export const skeletonLine = style({
  height: '12px',
  borderRadius: vars.radius.md,
  backgroundImage: `linear-gradient(90deg, ${vars.color.bgTertiary} 25%, ${vars.color.bgHover} 50%, ${vars.color.bgTertiary} 75%)`,
  backgroundSize: '800px 100%',
  animationName: shimmer,
  animationDuration: '1.4s',
  animationTimingFunction: 'linear',
  animationIterationCount: 'infinite',
});
export const predecessorNotice = style({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '8px',
  padding: '12px 16px',
  paddingInlineStart: `calc(${TEXT_COLUMN_START} - 16px)`,
  fontSize: chatSize(0.82),
  color: vars.color.textMuted,
  flexShrink: 0,
  borderBottom: `1px solid ${vars.color.border}`,
  selectors: {
    [`${centeredSystemRows} &`]: { justifyContent: 'center', paddingInline: '16px' },
  },
});

export const predecessorNoticeBtn = style({
  background: 'none',
  border: 'none',
  color: vars.color.accent,
  cursor: 'pointer',
  fontSize: chatSize(0.82),
  fontWeight: 600,
  fontFamily: 'inherit',
  padding: 0,
  textDecoration: 'underline',
  whiteSpace: 'nowrap',
});

export const timelineStart = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: '6px',
  padding: '24px 16px 8px',
  color: vars.color.textMuted,
  fontSize: chatSize(0.82),
  textAlign: 'center',
  flexShrink: 0,
  userSelect: 'none',
});

export const timelineStartIcon = style({
  width: '40px',
  height: '40px',
  borderRadius: '50%',
  backgroundColor: vars.color.bgTertiary,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  marginBottom: '4px',
  color: vars.color.textMuted,
});

export const timelineStartTitle = style({
  fontWeight: 600,
  fontSize: chatSize(0.88),
  color: vars.color.textSecondary,
});

export const dateSeparator = style({
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  paddingBlock: '12px 4px',
  paddingInline: `16px ${rowPadEnd}`,
  fontSize: chatSize(0.78),
  color: vars.color.textMuted,
  fontWeight: 600,
  letterSpacing: '0.04em',
  '::before': { content: '""', flex: 1, height: '1px', backgroundColor: vars.color.border },
  '::after': { content: '""', flex: 1, height: '1px', backgroundColor: vars.color.border },
});

export const msgAvatarCol = style({
  flexShrink: 0,
  width: '36px',
  display: 'flex',
  justifyContent: 'center',
  paddingTop: '2px',
});

export const msgRow = style({
  display: 'flex',
  alignItems: 'flex-start',
  gap: '12px',
  paddingBlock: `${chatSpace(6)} ${chatSpace(2)}`,
  paddingInline: `16px ${rowPadEnd}`,
  position: 'relative',
  containerType: 'inline-size',
});

export const msgRowGrouped = style([
  msgRow,
  { paddingTop: chatSpace(1), paddingBottom: chatSpace(1) },
]);

export const msgRowActive = style({
  zIndex: 1,
});

// Hover highlight region wrapping avatar + message body; the read-receipts column sits to its right
// so the highlight stops at the box edge. Highlighting also triggers from a row hover (e.g. moving
// the pointer over the receipts column) so the toolbar and the highlight stay in sync.
export const msgHoverRegion = style({
  display: 'flex',
  alignItems: 'flex-start',
  gap: '12px',
  flex: 1,
  minWidth: 0,
  position: 'relative',
  borderRadius: vars.radius.lg,
  selectors: {
    '&:hover': { backgroundColor: vars.color.bgHover },
    [`${msgRow}:hover &`]: { backgroundColor: vars.color.bgHover },
    [`${msgRowGrouped}:hover &`]: { backgroundColor: vars.color.bgHover },
  },
});

// Sender name + timestamp row (sits above the first message content)
export const msgMeta = style({
  display: 'flex',
  alignItems: 'baseline',
  gap: '8px',
  flexWrap: 'wrap',
});
export const msgSender = style({
  font: 'inherit',
  fontWeight: 600,
  fontSize: chatSize(0.95),
  lineHeight: 1.15,
  color: vars.color.textPrimary,
  cursor: 'pointer',
  border: 'none',
  background: 'none',
  padding: 0,
  ':hover': { textDecoration: 'underline' },
});
export const msgPersonaVia = style({
  font: 'inherit',
  fontSize: chatSize(0.72),
  color: vars.color.textMuted,
  cursor: 'pointer',
  border: 'none',
  background: 'none',
  padding: 0,
  ':hover': { textDecoration: 'underline' },
});
export const msgTime = style({
  color: vars.color.textMuted,
  fontSize: chatSize(0.72),
  opacity: 0,
  transition: `opacity ${fast}`,
  selectors: {
    [`${msgRow}:hover &`]: { opacity: 1 },
    [`${msgRowGrouped}:hover &`]: { opacity: 1 },
  },
});

export const msgTimeShown = style([msgTime, { opacity: 1 }]);

export const msgBody = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '1px',
  flex: 1,
  minWidth: 0,
  paddingInlineEnd: '12px',
});

export const msgBodyOwnRight = style({
  paddingInlineStart: '48px',
});

globalStyle(`${msgBodyOwnRight} > ${msgMeta}`, { justifyContent: 'flex-end' });

export const msgContent = style({
  backgroundColor: 'transparent',
  color: vars.color.textPrimary,
  fontSize: chatSize(0.95),
  lineHeight: '1.375',
  wordBreak: 'break-word',
  position: 'relative',
  display: 'inline',
});

// Grouped follow-up: content only, already indented by avatar spacer
export const msgContentGrouped = style([
  msgContent,
  {
    display: 'inline-flex',
    alignItems: 'flex-end',
    flexWrap: 'wrap',
    gap: '0 6px',
    maxWidth: '100%',
  },
]);

globalStyle(`${msgContentGrouped} > *`, { minWidth: 0 });

// Classic variant: same baseline structure, message content rendered inside bubbles.
const msgBubbleBase = {
  backgroundColor: vars.color.msgOtherBg,
  padding: '7px 12px',
  borderRadius: vars.radius.lg,
};

export const msgContentClassic = style([
  msgContent,
  msgBubbleBase,
  {
    display: 'inline-block',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    selectors: { [`${msgBodyOwnRight} &`]: { alignSelf: 'flex-end' } },
  },
]);

// Everything inside your own bubble (text, links, cards, polls) takes the bubble's colours, so it
// reads on solid bubbles too
const { text, accent, status, bg, border, message } = tokens.color;
const ownBubble = {
  backgroundColor: vars.color.msgMineBg,
  vars: {
    [text.primary]: message.mineText,
    [text.secondary]: message.mineSecondary,
    [text.muted]: message.mineMuted,
    [text.disabled]: message.mineFaint,
    [text.link]: message.mineLink,
    [text.onAccent]: message.mineOnAccent,
    [accent.default]: message.mineAccent,
    [status.danger]: message.mineDanger,
    [bg.surface]: message.mineSurface,
    [bg.raised]: message.mineRaised,
    [bg.hover]: message.mineHover,
    [border.default]: message.mineBorder,
  },
};

export const msgContentClassicOwn = style([msgContentClassic, ownBubble]);

export const msgContentClassicGrouped = style([
  msgContentGrouped,
  msgBubbleBase,
  {
    alignSelf: 'flex-start',
    selectors: { [`${msgBodyOwnRight} &`]: { alignSelf: 'flex-end' } },
  },
]);

export const msgContentClassicGroupedOwn = style([msgContentClassicGrouped, ownBubble]);

export const mediaBox = style({
  position: 'relative',
  overflow: 'hidden',
  width: '100%',
  maxWidth: '320px',
  borderRadius: vars.radius.sm,
  backgroundColor: vars.color.border,
  selectors: {
    [`${msgContentClassic} &, ${msgContentClassicOwn} &, ${msgContentClassicGrouped} &, ${msgContentClassicGroupedOwn} &`]:
      {
        width: '320px',
        maxWidth: '100%',
      },
  },
});

export const stickerBox = style({
  position: 'relative',
  overflow: 'hidden',
  width: '152px',
  borderRadius: vars.radius.sm,
});

export const mediaBoxPulse = style({
  position: 'absolute',
  inset: 0,
  animation: `${pulse} 1.5s ease-in-out infinite`,
  selectors: {
    [`${stickerBox} &`]: {
      backgroundColor: vars.color.border,
    },
  },
});

export const stickerPulseGlyph = style({
  position: 'absolute',
  top: '50%',
  left: '50%',
  transform: 'translate(-50%, -50%)',
  color: vars.color.textMuted,
});

export const mediaBoxFillWrap = style({
  position: 'absolute',
  inset: 0,
  display: 'block',
  width: '100%',
  height: '100%',
  overflow: 'hidden',
});

export const mediaFill = style({
  width: '100%',
  height: '100%',
  objectFit: 'contain',
  display: 'block',
});

export const mediaClickable = style({
  cursor: 'pointer',
  border: 'none',
  padding: 0,
  background: 'none',
  textAlign: 'initial',
});

export const videoExpandBtn = style({
  position: 'absolute',
  top: '8px',
  insetInlineEnd: '8px',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '30px',
  height: '30px',
  borderRadius: vars.radius.sm,
  border: 'none',
  backgroundColor: 'rgba(0,0,0,0.5)',
  color: '#fff',
  cursor: 'pointer',
  zIndex: 1,
  transition: `background-color ${fast}`,
  ':hover': {
    backgroundColor: 'rgba(0,0,0,0.75)',
  },
  ':focus-visible': {
    outline: `2px solid ${vars.color.accent}`,
  },
});

export const msgAudioSkeleton = style({
  width: '280px',
  height: '56px',
  borderRadius: vars.radius.sm,
  backgroundColor: vars.color.border,
  animation: `${pulse} 1.5s ease-in-out infinite`,
});

export const mediaWrap = style({
  display: 'block',
  width: '100%',
});

export const mediaCaption = style({
  display: 'block',
  color: vars.color.textPrimary,
  fontSize: chatSize(0.9),
  lineHeight: '1.5',
  wordBreak: 'break-word',
  marginTop: '4px',
});

export const mediaError = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  maxWidth: '320px',
  padding: '4px 0',
  fontSize: chatSize(0.85),
  color: vars.color.textMuted,
});

const mediaFadeInKeyframes = keyframes({
  from: { opacity: 0 },
  to: { opacity: 1 },
});

export const mediaFadeIn = style({
  animation: `${mediaFadeInKeyframes} 150ms ease-out`,
});

export const mediaBoxError = style({
  position: 'absolute',
  inset: 0,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '8px',
  padding: '12px',
  textAlign: 'center',
  fontSize: chatSize(0.85),
  color: vars.color.textMuted,
  backgroundColor: vars.color.bgTertiary,
});

export const mediaSpoilerOverlay = style({
  position: 'absolute',
  inset: 0,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '8px',
  width: '100%',
  height: '100%',
  border: 'none',
  padding: '12px',
  cursor: 'pointer',
  backgroundColor: 'rgba(0, 0, 0, 0.55)',
  backdropFilter: 'blur(6px)',
  WebkitBackdropFilter: 'blur(6px)',
  transition: 'background-color 0.2s ease',
  ':hover': {
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
  },
  ':focus-visible': {
    outline: `2px solid ${vars.color.accent}`,
    outlineOffset: '2px',
  },
});

export const mediaSpoilerChip = style({
  display: 'inline-flex',
  alignItems: 'center',
  padding: '2px 10px',
  borderRadius: vars.radius.full,
  lineHeight: '20px',
  fontSize: chatSize(0.72),
  fontWeight: 600,
  letterSpacing: '0.5px',
  textTransform: 'uppercase',
  color: '#fff',
  backgroundColor: 'rgba(0, 0, 0, 0.45)',
  userSelect: 'none',
});

export const mediaSpoilerReason = style({
  maxWidth: '100%',
  fontSize: chatSize(0.78),
  lineHeight: '1.4',
  color: 'rgba(255, 255, 255, 0.85)',
  textAlign: 'center',
  wordBreak: 'break-word',
});

export const animatedImageFill = style({
  position: 'relative',
  display: 'block',
  width: '100%',
  height: '100%',
});

export const animatedImageBadge = style({
  position: 'absolute',
  top: '6px',
  insetInlineStart: '6px',
  zIndex: 1,
  padding: '0 6px',
  lineHeight: '18px',
  fontSize: vars.font.size.xs,
  fontWeight: 700,
  letterSpacing: '0.5px',
  color: '#fff',
  backgroundColor: 'rgba(0, 0, 0, 0.6)',
  borderRadius: vars.radius.md,
  pointerEvents: 'none',
  userSelect: 'none',
});

export const gallery = style({
  display: 'grid',
  gap: '4px',
  maxWidth: '400px',
  width: '100%',
  borderRadius: vars.radius.lg,
  padding: '2px',
  selectors: {
    [`${msgContentClassic} &, ${msgContentClassicOwn} &, ${msgContentClassicGrouped} &, ${msgContentClassicGroupedOwn} &`]:
      {
        width: '400px',
      },
  },
});

export const galleryTile = style({
  position: 'relative',
  overflow: 'hidden',
  border: 'none',
  padding: 0,
  margin: 0,
  display: 'block',
  minHeight: 0,
  minWidth: 0,
  width: '100%',
  borderRadius: vars.radius.md,
  backgroundColor: vars.color.border,
  cursor: 'zoom-in',
  ':hover': {
    filter: 'brightness(1.08)',
  },
});

export const galleryTileImg = style({
  width: '100%',
  height: '100%',
  objectFit: 'cover',
  display: 'block',
  userSelect: 'none',
});

export const galleryTileSkeleton = style({
  width: '100%',
  height: '100%',
  minHeight: '48px',
  backgroundColor: vars.color.border,
  animation: `${pulse} 1.5s ease-in-out infinite`,
});

export const galleryMore = style([
  galleryTile,
  {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#fff',
    fontSize: chatSize(1.1),
    fontWeight: 600,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    cursor: 'zoom-in',
    ':hover': {
      backgroundColor: 'rgba(0, 0, 0, 0.7)',
    },
  },
]);

export const fileCard = style({
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  width: '100%',
  maxWidth: '320px',
  padding: '8px 10px',
  borderRadius: vars.radius.md,
  border: `1px solid ${vars.color.border}`,
  backgroundColor: vars.color.bgSecondary,
  selectors: {
    [`${msgContentClassic} &, ${msgContentClassicOwn} &, ${msgContentClassicGrouped} &, ${msgContentClassicGroupedOwn} &`]:
      { width: '320px' },
  },
});

export const fileIcon = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '36px',
  height: '36px',
  flexShrink: 0,
  borderRadius: vars.radius.sm,
  backgroundColor: vars.color.bgTertiary,
  color: vars.color.accent,
});

export const fileInfo = style({
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'center',
  gap: '2px',
  flex: 1,
  minWidth: 0,
});

export const fileName = style({
  fontSize: chatSize(0.9),
  fontWeight: 500,
  color: vars.color.textPrimary,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const fileSize = style({
  fontSize: chatSize(0.78),
  color: vars.color.textMuted,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

globalStyle(`${fileCard} a, ${fileCard} a:hover`, {
  textDecoration: 'none',
});

export const fileSkeleton = style([
  fileCard,
  {
    color: vars.color.accent,
    opacity: 0.5,
    animation: `${pulse} 1.5s ease-in-out infinite`,
  },
]);

export const loadingText = style({
  opacity: 0.5,
  fontSize: chatSize(0.8),
});

export const emoteMsg = style({
  color: 'inherit',
  opacity: 0.85,
});

export const actionsVisible = style({
  display: 'flex',
});

const editedMarkerBase = {
  fontSize: chatSize(0.72),
  color: vars.color.textMuted,
  fontStyle: 'italic',
  whiteSpace: 'nowrap',
  padding: 0,
  border: 'none',
  background: 'none',
  fontFamily: 'inherit',
  cursor: 'pointer',
  ':hover': { textDecoration: 'underline' },
} as const;

// Inline next to the sender name, revealed on row hover
export const editedMarkerHeader = style([
  editedMarkerBase,
  {
    opacity: 0,
    transition: `opacity ${fast}`,
    selectors: {
      [`${msgRow}:hover &`]: { opacity: 1 },
      [`${msgRowGrouped}:hover &`]: { opacity: 1 },
    },
  },
]);

// Sits inside grouped content next to the message text, revealed on row hover
export const editedMarkerGrouped = style([
  editedMarkerBase,
  {
    lineHeight: '1.375',
    alignSelf: 'flex-end',
    flexShrink: 0,
    opacity: 0,
    transition: `opacity ${fast}`,
    selectors: {
      [`${msgRow}:hover &`]: { opacity: 1 },
      [`${msgRowGrouped}:hover &`]: { opacity: 1 },
    },
  },
]);

// Same spot but always visible (classic variant)
export const editedMarkerGroupedClassic = style([
  editedMarkerBase,
  {
    lineHeight: '1.375',
    alignSelf: 'flex-end',
    flexShrink: 0,
  },
]);

export const redactedMsg = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  fontStyle: 'italic',
  color: vars.color.textMuted,
  fontSize: chatSize(0.85),
});

export const noticeMsg = style({
  color: vars.color.textMuted,
  fontSize: chatSize(0.85),
});

const markdownContentClasses = [
  msgContent,
  msgContentGrouped,
  msgContentClassic,
  msgContentClassicOwn,
  msgContentClassicGrouped,
  msgContentClassicGroupedOwn,
  emoteMsg,
  noticeMsg,
  formattedTopic,
];

const scopedContentSelectors = (children: string): string =>
  children
    .split(',')
    .map((child) => child.trim())
    .flatMap((child) => markdownContentClasses.map((c) => `${c} ${child}`))
    .join(', ');

globalStyle(scopedContentSelectors('ol, ul'), {
  margin: '6px 0',
  paddingInlineStart: '1.6em',
  listStylePosition: 'outside',
});
globalStyle(scopedContentSelectors('ol'), {
  listStyleType: 'decimal',
});
globalStyle(scopedContentSelectors('ul'), {
  listStyleType: 'disc',
});
globalStyle(scopedContentSelectors('li'), {
  margin: '2px 0',
});
globalStyle(scopedContentSelectors('ol ol, ul ul, ol ul, ul ol'), {
  marginTop: '2px',
  marginBottom: '2px',
});

globalStyle(scopedContentSelectors('h1'), {
  fontSize: '1.4em',
  fontWeight: 600,
  lineHeight: 1.3,
  margin: '8px 0 4px',
});
globalStyle(scopedContentSelectors('h2'), {
  fontSize: '1.28em',
  fontWeight: 600,
  lineHeight: 1.3,
  margin: '8px 0 4px',
});
globalStyle(scopedContentSelectors('h3'), {
  fontSize: '1.16em',
  fontWeight: 600,
  lineHeight: 1.3,
  margin: '8px 0 4px',
});
globalStyle(scopedContentSelectors('h4'), {
  fontSize: '1.06em',
  fontWeight: 600,
  lineHeight: 1.3,
  margin: '8px 0 4px',
});
globalStyle(scopedContentSelectors('h5'), {
  fontSize: '0.98em',
  fontWeight: 600,
  lineHeight: 1.3,
  margin: '8px 0 4px',
});
globalStyle(scopedContentSelectors('h6'), {
  fontSize: '0.9em',
  fontWeight: 600,
  lineHeight: 1.3,
  margin: '8px 0 4px',
  color: vars.color.textMuted,
});
globalStyle(
  scopedContentSelectors(
    'h1:first-child, h2:first-child, h3:first-child, h4:first-child, h5:first-child, h6:first-child'
  ),
  {
    marginTop: 0,
  }
);

globalStyle(scopedContentSelectors('hr'), {
  border: 'none',
  borderTop: `1px solid ${vars.color.border}`,
  margin: '10px 0',
});

globalStyle(scopedContentSelectors('table'), {
  borderCollapse: 'collapse',
  margin: '8px 0',
  maxWidth: '100%',
  display: 'block',
  overflowX: 'auto',
});
globalStyle(scopedContentSelectors('th, td'), {
  border: `1px solid ${vars.color.border}`,
  padding: '4px 8px',
  textAlign: 'start',
});
globalStyle(scopedContentSelectors('th'), {
  backgroundColor: vars.color.bgTertiary,
  fontWeight: 600,
});
globalStyle(scopedContentSelectors('caption'), {
  fontSize: '0.85em',
  color: vars.color.textMuted,
  padding: '4px 0',
  textAlign: 'start',
});

globalStyle(scopedContentSelectors('details'), {
  margin: '6px 0',
});
globalStyle(scopedContentSelectors('summary'), {
  cursor: 'pointer',
  fontWeight: 500,
});

export const locationMsg = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  color: vars.color.textSecondary,
});

export const locationLink = style({
  color: vars.color.accent,
  textDecoration: 'none',
  fontWeight: 500,
  selectors: {
    '&:hover': { textDecoration: 'underline' },
  },
});

export const emojiOnly = style({
  fontSize: chatSize(2.5),
  lineHeight: 1.2,
});

export const forwarded = style({
  borderInlineStart: `3px solid ${vars.color.accent}`,
  paddingInlineStart: '8px',
  borderRadius: vars.radius.xs,
});

export const forwardedLabel = style({
  display: 'flex',
  alignItems: 'center',
  gap: '4px',
  color: vars.color.textMuted,
  fontSize: chatSize(0.95),
  fontStyle: 'italic',
  marginBottom: '2px',
});

export const replyQuote = style({
  display: 'block',
  width: '100%',
  textAlign: 'start',
  background: 'none',
  border: 'none',
  padding: 0,
  font: 'inherit',
  color: vars.color.textMuted,
  borderInlineStart: `3px solid ${vars.color.accent}`,
  paddingInlineStart: '8px',
  marginBottom: '4px',
  fontSize: chatSize(0.95),
  borderRadius: vars.radius.xs,
  cursor: 'pointer',
  ':hover': {
    color: vars.color.textPrimary,
  },
  selectors: {
    [`${msgBodyOwnRight} &`]: { alignSelf: 'flex-end', width: 'auto', maxWidth: '100%' },
  },
});

export const replyMediaRow = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  maxWidth: '100%',
  verticalAlign: 'middle',
});

export const replyMediaThumb = style({
  width: '36px',
  height: '36px',
  objectFit: 'cover',
  borderRadius: vars.radius.sm,
  flexShrink: 0,
  verticalAlign: 'middle',
});

export const replyMediaThumbWrap = style({
  position: 'relative',
  display: 'inline-flex',
  width: '36px',
  height: '36px',
  flexShrink: 0,
  verticalAlign: 'middle',
});

export const replyMediaIcon = style({
  width: '36px',
  height: '36px',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: vars.radius.sm,
  backgroundColor: vars.color.bgTertiary,
  border: `1px solid ${vars.color.border}`,
  color: vars.color.accent,
  flexShrink: 0,
});

export const replyMediaText = style({
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const replyMediaCover = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  height: '20px',
  padding: '0 8px',
  borderRadius: vars.radius.lg,
  backgroundColor: vars.color.bgTertiary,
  border: `1px solid ${vars.color.border}`,
  color: vars.color.textSecondary,
  fontSize: chatSize(0.75),
  fontWeight: 600,
  letterSpacing: '0.4px',
  textTransform: 'uppercase',
  flexShrink: 0,
  verticalAlign: 'middle',
});

export const reactionsBar = style({
  display: 'flex',
  flexWrap: 'wrap',
  gap: '4px',
  marginTop: '4px',
  selectors: { [`${msgBodyOwnRight} &`]: { justifyContent: 'flex-end' } },
});

export const reactionChip = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  backgroundColor: vars.color.bgTertiary,
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.lg,
  padding: '2px 8px',
  maxWidth: '100%',
  minWidth: 0,
  fontSize: chatSize(0.95),
  cursor: 'pointer',
  userSelect: 'none',
  fontFamily: 'inherit',
  color: vars.color.textPrimary,
  transition: `opacity ${fast}, border-color ${fast}, background-color ${fast}`,
  ':hover': { borderColor: vars.color.accent, backgroundColor: vars.color.bgHover },
  animationName: scaleIn,
  animationDuration: '120ms',
  animationTimingFunction: 'ease-out',
  selectors: {
    '[data-hovered="false"] &': { opacity: 0.8 },
    '[data-hovered="true"] &': { opacity: 1 },
  },
});

export const reactionChipOwn = style([
  reactionChip,
  {
    borderColor: vars.color.accent,
    backgroundColor: vars.color.bgActive,
    ':hover': { backgroundColor: vars.color.bgActive, borderColor: vars.color.accentHover },
  },
]);

export const reactionChipLabel = style({
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const reactionImg = style({
  width: '1.1rem',
  height: '1.1rem',
  verticalAlign: 'middle',
  objectFit: 'contain',
});

export const reactionDetailsTooltip = style({
  display: 'flex',
  flexDirection: 'column',
  padding: '8px',
  borderRadius: vars.radius.md,
  whiteSpace: 'normal',
  maxWidth: '240px',
  maxHeight: '260px',
});

export const reactionDetails = style({
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
});

export const reactionDetailsHeader = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  padding: '2px 8px 8px',
  marginBottom: '4px',
  borderBottom: `1px solid ${vars.color.border}`,
  minWidth: 0,
});

export const reactionDetailsEmoji = style({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  width: '28px',
  height: '28px',
  fontSize: '26px',
  lineHeight: 1,
});

globalStyle(`${reactionDetailsEmoji} img`, { width: '28px', height: '28px' });

export const reactionDetailsShortcode = style({
  fontSize: chatSize(0.85),
  fontWeight: 600,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const reactionDetailsList = style({
  listStyle: 'none',
  margin: 0,
  padding: 0,
  minHeight: 0,
  ...laneOutset,
});

export const reactionDetailsRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  padding: '5px 8px',
  minWidth: 0,
});

export const reactionDetailsName = style({
  fontSize: chatSize(0.85),
  fontWeight: 500,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

const EMOJI_GLYPH_URI =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 256 256'%3E%3Cpath fill='%238e8ea8' d='M174.92,156c-10.29,17.79-27.39,28-46.92,28s-36.63-10.2-46.93-28a8,8,0,1,1,13.86-8c7.46,12.91,19.2,20,33.07,20s25.61-7.1,33.08-20a8,8,0,1,1,13.84,8ZM232,128a104.35,104.35,0,0,1-4.56,30.56,8,8,0,0,1-2,3.31l-63.57,63.57a7.9,7.9,0,0,1-3.3,2A104,104,0,1,1,232,128Zm-16,0a87.89,87.89,0,1,0-64,84.69L212.69,152A88.05,88.05,0,0,0,216,128ZM92,120a12,12,0,1,0-12-12A12,12,0,0,0,92,120Zm72-24a12,12,0,1,0,12,12A12,12,0,0,0,164,96Z'/%3E%3C/svg%3E";

const inlineEmojiPlaceholder = {
  aspectRatio: '1 / 1',
  borderRadius: vars.radius.xs,
  backgroundColor: vars.color.border,
  backgroundImage: `url("${EMOJI_GLYPH_URI}")`,
  backgroundRepeat: 'no-repeat',
  backgroundPosition: 'center',
  backgroundSize: '65% 65%',
  animation: `${pulse} 1.5s ease-in-out infinite`,
  color: 'transparent',
};

globalStyle('img[data-mx-emoticon]', {
  display: 'inline-block',
  width: 'auto',
  height: '1em',
  verticalAlign: 'middle',
  objectFit: 'contain',
  margin: '0 1px',
});

globalStyle('img[data-mx-emoticon]:not([data-media-loaded])', inlineEmojiPlaceholder);

export const reactionQuickAdd = style([
  reactionChip,
  {
    padding: '2px 8px',
    color: vars.color.textMuted,
    opacity: 0,
    transition: `opacity ${fast}, border-color ${fast}, background-color ${fast}`,
    selectors: {
      '[data-hovered="false"] &': { opacity: 0 },
      '[data-hovered="true"] &': { opacity: 1 },
      [`${msgBodyOwnRight} &`]: { order: -1 },
    },
    '@media': {
      '(pointer: coarse)': {
        opacity: 1,
      },
    },
  },
]);

export const reactionQuickAddIconWrap = style({
  position: 'relative',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
});

export const reactionQuickAddPlus = style({
  position: 'absolute',
  top: '-5px',
  insetInlineEnd: '-5px',
  fontSize: chatSize(0.55),
  fontWeight: 800,
  lineHeight: 1,
  color: 'inherit',
  backgroundColor: vars.color.bgSecondary,
  borderRadius: '50%',
  width: '8px',
  height: '8px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
});

export const msgActions = style({
  position: 'absolute',
  insetInlineEnd: '48px',
  top: '-30px',
  gap: '3px',
  backgroundColor: vars.color.bgSecondary,
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.sm,
  padding: '3px 5px',
  zIndex: 10,
  '@container': {
    '(max-width: 420px)': {
      insetInlineEnd: '12px',
    },
  },
  '@media': {
    [TOUCH_FIRST_QUERY]: { selectors: { '&&': { display: 'none' } } },
  },
});

export const msgBubbleRow = style({
  display: 'flex',
  alignItems: 'flex-start',
  position: 'relative',
  selectors: { [`${msgBodyOwnRight} &`]: { justifyContent: 'flex-end' } },
});

globalStyle(`${msgBubbleRow} > :first-child`, { minWidth: 0 });

// When the toolbar doesn't fit past the bubble's end, the auto margin collapses and flex-end
// overflow keeps it inside the row
export const msgActionsSlot = style({
  flex: '1 1 0',
  minWidth: 0,
  height: 0,
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'flex-end',
  selectors: { [`${msgBodyOwnRight} &`]: { flex: '0 0 0' } },
});

export const msgActionsBeside = style({
  selectors: {
    '&&': {
      position: 'relative',
      top: 'auto',
      insetInlineEnd: 'auto',
      flexShrink: 0,
      marginInlineStart: '-32px',
      marginInlineEnd: 'auto',
      transform: 'translateY(calc(-100% + 6px))',
    },
    [`${msgBodyOwnRight} &&`]: {
      position: 'absolute',
      top: 0,
      insetInlineEnd: 0,
      margin: 0,
    },
  },
});

export const msgActionBtn = style({
  width: '30px',
  height: '30px',
  borderRadius: vars.radius.sm,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  border: 'none',
  color: vars.color.textMuted,
  fontSize: chatSize(0.83),
  ':hover': { backgroundColor: vars.color.bgHover, color: vars.color.textPrimary },
});

export const msgActionBtnPinned = style([
  msgActionBtn,
  {
    color: vars.color.accent,
    ':hover': { backgroundColor: vars.color.bgHover, color: vars.color.accent },
  },
]);

export const editContainer = style({
  borderRadius: vars.radius.lg,
  border: `2px solid ${vars.color.accent}`,
  backgroundColor: vars.color.bgSecondary,
  padding: '8px',
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
  width: '100%',
  maxWidth: '90%',
  alignSelf: 'flex-start',
  position: 'relative',
});

// Slate rich editor inside the inline edit bubble
export const editRichEditor = style({
  width: '100%',
  minHeight: '50px',
  maxHeight: '200px',
  border: 'none',
  outline: 'none',
  backgroundColor: 'transparent',
  color: vars.color.textPrimary,
  fontFamily: 'inherit',
  fontSize: chatSize(0.95),
  lineHeight: '1.375',
  padding: '4px 0',
  overflowY: 'auto',
  wordBreak: 'break-word',
});

globalStyle(`${editRichEditor} p`, { margin: 0 });
globalStyle(`${editRichEditor} p + p`, { marginTop: '2px' });
globalStyle(`${editRichEditor} blockquote`, {
  margin: '2px 0',
  paddingInlineStart: '10px',
  borderInlineStart: `3px solid ${vars.color.accent}`,
  color: vars.color.textMuted,
});
globalStyle(`${editRichEditor} pre`, {
  margin: '2px 0',
  padding: '4px 8px',
  backgroundColor: vars.color.bgTertiary,
  borderRadius: vars.radius.sm,
  fontFamily: 'monospace',
  fontSize: '0.9em',
  overflowX: 'auto',
});
globalStyle(`${editRichEditor} code`, {
  backgroundColor: vars.color.bgTertiary,
  borderRadius: vars.radius.xs,
  padding: '1px 4px',
  fontFamily: 'monospace',
  fontSize: '0.9em',
});
globalStyle(`${editRichEditor} a`, {
  color: vars.color.link,
  cursor: 'pointer',
});
globalStyle(`${editRichEditor} [data-slate-placeholder]`, {
  color: vars.color.textMuted,
  pointerEvents: 'none',
  userSelect: 'none',
});
globalStyle(`${editRichEditor} .mention-pill`, {
  display: 'inline-block',
  backgroundColor: `color-mix(in srgb, ${vars.color.accent} 15%, transparent)`,
  color: vars.color.accent,
  borderRadius: vars.radius.sm,
  padding: '0 4px',
  fontSize: '0.9em',
  fontWeight: 600,
  userSelect: 'none',
  cursor: 'default',
});

export const editActions = style({
  display: 'flex',
  justifyContent: 'flex-end',
  gap: '6px',
  alignItems: 'center',
});

export const editBtn = style({
  padding: '4px 12px',
  borderRadius: vars.radius.sm,
  fontSize: chatSize(0.82),
  border: 'none',
  cursor: 'pointer',
  fontFamily: 'inherit',
  fontWeight: 600,
  transition: `background-color ${fast}`,
});

export const editBtnSave = style([
  editBtn,
  {
    backgroundColor: vars.color.accent,
    color: vars.color.onAccent,
    ':hover': { backgroundColor: vars.color.accentHover },
    ':disabled': { opacity: 0.5, cursor: 'default' },
  },
]);

export const editBtnCancel = style([
  editBtn,
  {
    backgroundColor: vars.color.bgTertiary,
    color: vars.color.textPrimary,
    ':hover': { backgroundColor: vars.color.bgHover },
  },
]);

export const unreadDivider = style({
  display: 'grid',
  gridTemplateColumns: '1fr auto 1fr',
  alignItems: 'center',
  gap: '8px',
  paddingBlock: '6px',
  paddingInline: `16px ${rowPadEnd}`,
});

export const unreadDividerLines = style({
  flex: 1,
  height: '1px',
  backgroundColor: vars.color.accent,
});

export const unreadDividerLabel = style({
  textAlign: 'center',
  fontSize: chatSize(0.75),
  color: vars.color.accent,
  fontWeight: 700,
  whiteSpace: 'nowrap',
  userSelect: 'none',
  letterSpacing: '0.03em',
  textTransform: 'uppercase',
});

export const unreadDividerRight = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
});

export const unreadDividerDismiss = style({
  flexShrink: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '16px',
  height: '16px',
  borderRadius: '50%',
  border: 'none',
  backgroundColor: vars.color.accent,
  color: vars.color.onAccent,
  cursor: 'pointer',
  padding: 0,
  opacity: 0.8,
  ':hover': { opacity: 1 },
});

const fadeIn = keyframes({
  from: { opacity: 0, transform: 'translateY(6px)' },
  to: { opacity: 1, transform: 'translateY(0)' },
});

export const scrollToBottomAnchor = style({
  position: 'relative',
  height: 0,
  flexShrink: 0,
});

export const scrollToBottomBtn = style({
  position: 'absolute',
  bottom: '12px',
  insetInlineEnd: '20px',
  width: '36px',
  height: '36px',
  borderRadius: '50%',
  backgroundColor: vars.color.accent,
  color: vars.color.onAccent,
  border: 'none',
  cursor: 'pointer',
  fontSize: chatSize(0.9),
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 10,
  animationName: fadeIn,
  animationDuration: '120ms',
  animationTimingFunction: 'ease-out',
  ':hover': { backgroundColor: vars.color.accentHover },
});

export const unreadBarAnchor = style({
  position: 'relative',
  height: 0,
  flexShrink: 0,
});

export const unreadBar = style({
  position: 'absolute',
  top: '8px',
  left: '50%',
  transform: 'translateX(-50%)',
  display: 'flex',
  alignItems: 'stretch',
  height: '32px',
  overflow: 'hidden',
  borderRadius: '16px',
  backgroundColor: vars.color.accent,
  color: vars.color.onAccent,
  zIndex: 10,
  animationName: fadeIn,
  animationDuration: '120ms',
  animationTimingFunction: 'ease-out',
});

const unreadBarButton = style({
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  border: 'none',
  backgroundColor: 'transparent',
  color: 'inherit',
  fontFamily: 'inherit',
  fontSize: chatSize(0.85),
  fontWeight: 600,
  whiteSpace: 'nowrap',
  cursor: 'pointer',
  ':hover': { backgroundColor: vars.color.accentHover },
});

export const unreadBarJump = style([
  unreadBarButton,
  { paddingBlock: 0, paddingInlineStart: '14px', paddingInlineEnd: '8px' },
]);

export const unreadBarDismiss = style([
  unreadBarButton,
  { paddingBlock: 0, paddingInlineStart: '8px', paddingInlineEnd: '12px' },
]);

export const tombstoneBanner = style({
  display: 'flex',
  alignItems: 'center',
  gap: '12px',
  padding: '12px 16px',
  backgroundColor: vars.color.bgTertiary,
  borderBottom: `1px solid ${vars.color.border}`,
  fontSize: chatSize(0.9),
  color: vars.color.textPrimary,
  flexShrink: 0,
});

export const tombstoneBannerText = style({
  flex: 1,
});

export const tombstoneBannerBtn = style({
  padding: '6px 14px',
  borderRadius: vars.radius.sm,
  border: 'none',
  backgroundColor: vars.color.accent,
  color: vars.color.onAccent,
  fontSize: chatSize(0.85),
  fontWeight: 600,
  cursor: 'pointer',
  fontFamily: 'inherit',
  whiteSpace: 'nowrap',
  flexShrink: 0,
  ':hover': {
    backgroundColor: vars.color.accentHover,
  },
});

export const searchBanner = style({
  padding: '4px 16px',
  fontSize: chatSize(0.8),
  backgroundColor: vars.color.bgAccentGlow1,
  color: vars.color.accent,
  borderBottom: `1px solid ${vars.color.border}`,
  flexShrink: 0,
});

export const searchMatchActive = style({
  outline: `2px solid ${vars.color.accent}`,
  outlineOffset: '-2px',
  borderRadius: vars.radius.sm,
});

const jumpFlashKeyframes = keyframes({
  '0%': { backgroundColor: vars.color.bgActive },
  '100%': { backgroundColor: 'transparent' },
});

export const msgJumpFlash = style({
  selectors: {
    [`&[data-flashing='true']::before`]: {
      content: '""',
      position: 'absolute',
      inset: 0,
      borderRadius: vars.radius.lg,
      pointerEvents: 'none',
      zIndex: 0,
      animationName: jumpFlashKeyframes,
      animationDuration: '1.5s',
      animationTimingFunction: 'ease-out',
      animationFillMode: 'forwards',
    },
  },
});

export const msgLive = style({
  animationName: fadeInUp,
  animationDuration: '120ms',
  animationTimingFunction: 'ease-out',
});

export const systemMsgRow = style({
  paddingBlock: '4px',
  paddingInline: `16px ${rowPadEnd}`,
  paddingInlineStart: TEXT_COLUMN_START,
  color: vars.color.textMuted,
  fontSize: chatSize(0.82),
  fontStyle: 'italic',
  lineHeight: 1.5,
  userSelect: 'none',
  wordBreak: 'break-word',
  selectors: {
    [`${centeredSystemRows} &`]: { paddingInline: `16px ${rowPadEnd}`, textAlign: 'center' },
  },
});

export const systemMsgIcon = style({
  display: 'inline-flex',
  verticalAlign: 'middle',
  marginInlineEnd: '6px',
});

globalStyle(`${systemMsgIcon} > * > *`, {
  width: chatSize(1.05),
  height: chatSize(1.05),
  fontSize: chatSize(0.5),
});

export const systemMsgInlineName = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  marginInlineStart: '4px',
  verticalAlign: 'middle',
});

export const systemMsgName = style({
  font: 'inherit',
  color: 'inherit',
  background: 'none',
  border: 'none',
  padding: 0,
  margin: 0,
  cursor: 'pointer',
  selectors: {
    '&:hover': {
      textDecoration: 'underline',
    },
    '&:focus-visible': {
      outline: `2px solid ${vars.color.accent}`,
      outlineOffset: '2px',
      borderRadius: vars.radius.xs,
    },
  },
});

export const memberSummaryRow = style({
  display: 'flex',
  alignItems: 'flex-start',
  gap: '12px',
  paddingBlock: '4px',
  paddingInline: `16px ${rowPadEnd}`,
  paddingInlineStart: TEXT_COLUMN_START,
  color: vars.color.textMuted,
  fontSize: chatSize(0.82),
  fontStyle: 'italic',
  lineHeight: 1.5,
  userSelect: 'none',
  selectors: {
    [`${centeredSystemRows} &`]: {
      paddingInline: `16px ${rowPadEnd}`,
      justifyContent: 'center',
      textAlign: 'center',
    },
  },
});

export const memberSummaryContent = style({
  flex: 1,
  minWidth: 0,
  wordBreak: 'break-word',
  selectors: {
    [`${centeredSystemRows} &`]: { flexGrow: 0, flexBasis: 'auto' },
  },
});

export const memberSummaryRowClickable = style([memberSummaryRow, { cursor: 'pointer' }]);

export const memberSummaryAvatars = style({
  display: 'inline-flex',
  alignItems: 'center',
  verticalAlign: 'middle',
  marginInlineEnd: '6px',
});

export const memberSummaryAvatar = style({
  display: 'inline-flex',
  borderRadius: '50%',
  boxShadow: `0 0 0 2px ${vars.color.bgSecondary}`,
  marginInlineStart: '-5px',
  ':first-child': { marginInlineStart: 0 },
});

globalStyle(`${memberSummaryAvatar} > * > *`, {
  width: chatSize(1.05),
  height: chatSize(1.05),
  fontSize: chatSize(0.5),
});

export const memberSummaryToggle = style({
  font: 'inherit',
  fontStyle: 'normal',
  fontWeight: 500,
  color: vars.color.accent,
  background: 'none',
  border: 'none',
  padding: '0 2px',
  margin: 0,
  marginInlineStart: 'auto',
  flexShrink: 0,
  whiteSpace: 'nowrap',
  cursor: 'pointer',
  selectors: {
    [`${centeredSystemRows} &`]: { marginInlineStart: 0 },
    '&:hover': {
      textDecoration: 'underline',
    },
    '&:focus-visible': {
      outline: `2px solid ${vars.color.accent}`,
      outlineOffset: '2px',
      borderRadius: vars.radius.xs,
    },
  },
});

export const callLine = style({
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  paddingBlock: '4px',
  paddingInline: `${TEXT_COLUMN_START} ${rowPadEnd}`,
  color: vars.color.textMuted,
  fontSize: chatSize(0.82),
  fontStyle: 'italic',
  lineHeight: 1.5,
  userSelect: 'none',
  selectors: {
    [`${centeredSystemRows} &`]: {
      paddingInline: `16px ${rowPadEnd}`,
      justifyContent: 'center',
      textAlign: 'center',
    },
  },
});

export const callLineIcon = style({
  display: 'inline-flex',
  verticalAlign: 'middle',
  marginInlineEnd: '6px',
  color: vars.color.success,
});

export const callLineIconMissed = style([callLineIcon, { color: vars.color.error }]);

export const callLineText = style({
  minWidth: 0,
  wordBreak: 'break-word',
});

export const callLineTime = style({
  fontSize: chatSize(0.72),
  whiteSpace: 'nowrap',
  opacity: 0,
  transition: `opacity ${fast}`,
  selectors: {
    [`${callLine}:hover &`]: { opacity: 1 },
    // Takes no space (the margin undoes the row's gap), or the line would sit off-centre
    [`${centeredSystemRows} &`]: { width: 0, marginInlineEnd: '-6px' },
  },
});

export const callLineJoin = style({
  padding: '3px 12px',
  marginInlineStart: '6px',
  borderRadius: vars.radius.sm,
  border: 'none',
  backgroundColor: vars.color.accent,
  color: vars.color.onAccent,
  fontSize: chatSize(0.8),
  fontWeight: 600,
  cursor: 'pointer',
  fontFamily: 'inherit',
  whiteSpace: 'nowrap',
  flexShrink: 0,
  ':hover': {
    filter: 'brightness(1.1)',
  },
});

export const searchEmpty = style({
  padding: '32px 16px',
  textAlign: 'center',
  color: vars.color.textMuted,
  fontSize: chatSize(0.9),
});

globalStyle('blockquote', {
  borderInlineStart: `2px solid ${vars.color.accent}`,
  paddingInlineStart: '12px',
  margin: '8px 0',
  color: vars.color.textMuted,
});

globalStyle('code', {
  backgroundColor: vars.color.bgTertiary,
  borderRadius: vars.radius.sm,
  padding: '1px 5px',
  fontSize: '0.88em',
  fontFamily: "'SF Mono', 'Fira Code', 'JetBrains Mono', monospace",
});

globalStyle(':not(pre) > code:not([class])', {
  backgroundColor: `color-mix(in srgb, ${vars.color.textPrimary} 8%, transparent)`,
  border: `1px solid color-mix(in srgb, ${vars.color.textPrimary} 22%, transparent)`,
  WebkitBoxDecorationBreak: 'clone',
  boxDecorationBreak: 'clone',
});

globalStyle('pre', {
  backgroundColor: vars.color.bgTertiary,
  borderRadius: vars.radius.md,
  padding: '12px',
  margin: '8px 0',
  overflowX: 'auto',
  position: 'relative',
});

globalStyle('pre code', {
  backgroundColor: 'transparent',
  borderRadius: 0,
  padding: 0,
  fontSize: '0.85em',
});

export const bidiText = style({
  display: 'block',
  unicodeBidi: 'plaintext',
  selectors: { [`${emoteMsg} &`]: { display: 'inline' } },
});

export const againstPageDirection = style({ flexGrow: 1 });

globalStyle(`${bidiText} :is(p, li, blockquote, h1, h2, h3, h4, h5, h6, td, th)`, {
  unicodeBidi: 'plaintext',
});

export const richHtmlSegment = style({
  display: 'contents',
});

export const codeBlock = style({
  margin: '8px 0',
  borderRadius: vars.radius.md,
  overflow: 'hidden',
});

globalStyle(`${codeBlock} pre`, {
  margin: 0,
  borderRadius: 0,
});

export const codeBlockHeader = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
  padding: '4px 12px',
  backgroundColor: vars.color.bgTertiary,
  borderBottom: `1px solid ${vars.color.border}`,
});

export const codeBlockLabel = style({
  fontSize: chatSize(0.72),
  fontWeight: 600,
  color: vars.color.textMuted,
  textTransform: 'lowercase',
  fontFamily: "'SF Mono', 'Fira Code', 'JetBrains Mono', monospace",
});

export const codeCopyBtn = style({
  flexShrink: 0,
});

globalStyle('.mention-pill', {
  display: 'inline',
  backgroundColor: `rgba(${vars.color.accentRgb}, 0.18)`,
  color: vars.color.accent,
  borderRadius: vars.radius.sm,
  padding: '0 4px',
  fontSize: '0.92em',
  fontWeight: 600,
  whiteSpace: 'nowrap',
  cursor: 'pointer',
  userSelect: 'text',
});

globalStyle('.mention-pill:focus-visible', {
  outline: `2px solid ${vars.color.accent}`,
  outlineOffset: '1px',
});

globalStyle('a.mention-pill.room-pill', {
  color: vars.color.accent,
  textDecoration: 'none',
});

globalStyle('a.mention-pill.room-pill:hover', {
  textDecoration: 'underline',
});

globalStyle('.mention-pill.mention-pill-self', {
  backgroundColor: `color-mix(in srgb, ${vars.color.danger} 18%, transparent)`,
  color: vars.color.danger,
});

globalStyle('.room-mention', {
  backgroundColor: `color-mix(in srgb, ${vars.color.danger} 16%, transparent)`,
  color: vars.color.danger,
  borderRadius: vars.radius.xs,
  padding: '0 2px',
  fontWeight: 600,
  whiteSpace: 'nowrap',
});

globalStyle('.mention-pill.room-mention-pill', {
  backgroundColor: `color-mix(in srgb, ${vars.color.danger} 22%, transparent)`,
  color: vars.color.danger,
});

const bubbleClasses = [
  msgContentClassic,
  msgContentClassicOwn,
  msgContentClassicGrouped,
  msgContentClassicGroupedOwn,
];
const bubbleSelector = (descendant: string) =>
  bubbleClasses.map((c) => `${c} ${descendant}`).join(', ');

// Classic bubbles: other users' pills take the bubble's text colour so they read on any bubble;
// self and room mentions keep the danger colour from the rules above
globalStyle(bubbleSelector('.mention-pill:not(.mention-pill-self):not(.room-mention-pill)'), {
  color: 'inherit',
  backgroundColor: 'color-mix(in srgb, currentColor 14%, transparent)',
});

// Spoiler / content warning - blurred until clicked
globalStyle('[data-mx-spoiler]', {
  filter: 'blur(5px)',
  cursor: 'pointer',
  userSelect: 'none',
  borderRadius: vars.radius.sm,
  transition: 'filter 0.2s ease',
});

globalStyle('[data-mx-spoiler]:not([data-mx-spoiler-revealed]) *', {
  pointerEvents: 'none',
});

globalStyle('[data-mx-spoiler-revealed="true"]', {
  filter: 'none',
  cursor: 'default',
  userSelect: 'auto',
});

// Spoiler reason label - displayed above the blurred content
globalStyle('.spoiler-reason', {
  display: 'block',
  fontSize: chatSize(0.72),
  color: vars.color.textMuted,
  marginBottom: '2px',
});

globalStyle(bubbleSelector('a'), {
  color: vars.color.link,
});

export const readReceiptRow = style({
  display: 'flex',
  alignItems: 'center',
  alignSelf: 'flex-end',
  flexShrink: 0,
  width: '52px',
  minHeight: '16px',
});

export const readReceiptRowSpaced = style({
  marginTop: 0,
  paddingTop: '2px',
});

export const threadBadge = style({
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  alignSelf: 'flex-start',
  maxWidth: '100%',
  minWidth: 0,
  marginTop: '4px',
  paddingBlock: '3px',
  paddingInline: '7px 10px',
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.xl,
  background: vars.color.bgSecondary,
  color: vars.color.textMuted,
  fontSize: chatSize(0.8125),
  fontFamily: 'inherit',
  lineHeight: 1.35,
  textAlign: 'start',
  cursor: 'pointer',
  transition: `background-color ${fast}`,
  ':hover': { backgroundColor: vars.color.bgTertiary },
  selectors: { [`${msgBodyOwnRight} &`]: { alignSelf: 'flex-end' } },
});

export const threadBadgeIconWrap = style({
  position: 'relative',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
});

export const threadBadgeDot = style({
  position: 'absolute',
  insetInlineEnd: '-2px',
  bottom: '-2px',
  width: '8px',
  height: '8px',
  borderRadius: '50%',
  backgroundColor: vars.color.accent,
  boxShadow: `0 0 0 2px ${vars.color.bgSecondary}`,
});

export const threadBadgeDotMention = style([
  threadBadgeDot,
  { backgroundColor: vars.color.danger },
]);

export const threadBadgeCount = style({
  flexShrink: 0,
  fontWeight: 600,
  color: vars.color.textPrimary,
  fontVariantNumeric: 'tabular-nums',
});

export const threadBadgeName = style({
  display: 'flex',
  minWidth: 0,
  fontWeight: 600,
  color: vars.color.textPrimary,
});

export const threadBadgeNameText = style({
  maxWidth: '10ch',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const threadBadgeBody = style({
  // Gives way long before the name does
  flex: '1 1000 auto',
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  color: vars.color.textPrimary,
});

export const readReceiptAvatar = style({
  width: '16px',
  height: '16px',
  borderRadius: '50%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: chatSize(0.55),
  fontWeight: 700,
  color: '#fff',
  flexShrink: 0,
  overflow: 'hidden',
  userSelect: 'none',
  border: `1px solid ${vars.color.bgPrimary}`,
  marginInlineStart: '-6px',
  ':first-child': { marginInlineStart: 0 },
  cursor: 'default',
});

export const readReceiptAvatarImg = style({
  width: '100%',
  height: '100%',
  objectFit: 'cover',
  borderRadius: 'inherit',
});

export const readReceiptAvatarMark = style({
  width: '58%',
  height: '58%',
  display: 'block',
  color: '#fff',
});

export const readReceiptAvatarBtn = style({
  padding: 0,
  border: 'none',
  background: 'none',
  color: 'inherit',
  font: 'inherit',
  cursor: 'pointer',
});

export const readReceiptOverflowBtn = style({
  fontSize: chatSize(0.6),
  color: vars.color.textMuted,
  marginInlineStart: '3px',
  marginInlineEnd: '2px',
  whiteSpace: 'nowrap',
  userSelect: 'none',
  padding: 0,
  border: 'none',
  background: 'none',
  cursor: 'pointer',
  fontFamily: 'inherit',
  transition: `color ${fast}`,
  ':hover': { color: vars.color.textPrimary },
});

export const receiptPopoverTitle = style({
  fontSize: chatSize(0.72),
  fontWeight: 600,
  color: vars.color.textMuted,
  letterSpacing: '0.04em',
  padding: '2px 8px',
});

export const receiptPopoverItem = style({
  listStyle: 'none',
  margin: 0,
  padding: 0,
});

export const receiptPopoverRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  width: '100%',
  padding: '5px 8px',
  border: 'none',
  background: 'none',
  borderRadius: vars.radius.sm,
  cursor: 'pointer',
  color: vars.color.textPrimary,
  fontFamily: 'inherit',
  textAlign: 'start',
  transition: `background-color ${fast}`,
  ':hover': { backgroundColor: vars.color.bgHover },
});

export const receiptPopoverMeta = style({
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  flex: 1,
});

export const receiptPopoverUserName = style({
  fontSize: chatSize(0.85),
  fontWeight: 500,
  color: vars.color.textPrimary,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const receiptPopoverTime = style({
  fontSize: chatSize(0.72),
  color: vars.color.textMuted,
});

const sendingDim = keyframes({
  from: { opacity: 1 },
  to: { opacity: 0.6 },
});

export const msgSending = style({
  animation: `${sendingDim} 150ms ease-out 500ms both`,
});

export const msgFailed = style({
  opacity: 0.6,
});

export const sendFailedRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  flexBasis: '100%',
  marginTop: '6px',
  paddingTop: '6px',
  borderTop: `1px solid ${vars.color.error}33`,
  opacity: 1,
  fontSize: chatSize(0.78),
  flexWrap: 'wrap',
});

export const sendFailedIcon = style({
  color: vars.color.error,
  flexShrink: 0,
});

export const sendFailedText = style({
  color: vars.color.error,
  fontSize: chatSize(0.78),
  fontWeight: 500,
});

const failedPill = style({
  fontSize: chatSize(0.72),
  padding: '2px 8px',
  borderRadius: vars.radius.lg,
  border: `1px solid ${vars.color.border}`,
  cursor: 'pointer',
  fontFamily: 'inherit',
  fontWeight: 600,
  lineHeight: 1.4,
  background: 'none',
  transition: `border-color ${fast}, background-color ${fast}`,
});

export const sendRetryBtn = style([
  failedPill,
  {
    color: vars.color.accent,
    borderColor: vars.color.accent,
    ':hover': { backgroundColor: vars.color.bgActive, borderColor: vars.color.accentHover },
  },
]);

export const sendDiscardBtn = style([
  failedPill,
  {
    color: vars.color.textMuted,
    ':hover': { backgroundColor: vars.color.bgHover, color: vars.color.textPrimary },
  },
]);

export const chatDropZone = style({
  position: 'absolute',
  inset: 0,
  backgroundColor: `color-mix(in srgb, ${vars.color.accent} 12%, color-mix(in srgb, ${vars.color.bgPrimary} 75%, transparent))`,
  border: `2px dashed ${vars.color.accent}`,
  borderRadius: vars.radius.lg,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '12px',
  color: vars.color.accent,
  fontSize: chatSize(1.2),
  fontWeight: 600,
  zIndex: 200,
  pointerEvents: 'none',
  backdropFilter: 'blur(3px)',
});

const COMPACT_TIME_WIDTH = chatSize(3.4);
const COMPACT_GAP = '8px';
const COMPACT_INDENT = `calc(${COMPACT_TIME_WIDTH} + ${COMPACT_GAP})`;

export const msgRowCompact = style([
  msgRow,
  { paddingTop: chatSpace(1), paddingBottom: chatSpace(1) },
]);

export const compactBody = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '2px',
  flex: 1,
  minWidth: 0,
  paddingInlineStart: COMPACT_INDENT,
  paddingInlineEnd: '12px',
});

export const compactLine = style({
  display: 'flow-root',
  minWidth: 0,
  color: vars.color.textPrimary,
  fontSize: chatSize(0.95),
  lineHeight: '1.55',
  wordBreak: 'break-word',
});

export const compactHeader = style({
  float: 'inline-start',
  display: 'flex',
  alignItems: 'baseline',
  gap: COMPACT_GAP,
  marginInlineStart: `calc(-1 * ${COMPACT_INDENT})`,
  marginInlineEnd: '6px',
  whiteSpace: 'nowrap',
});

globalStyle(`${compactLine} ${compactHeader} > *`, { lineHeight: 'inherit' });

export const compactTime = style({
  width: COMPACT_TIME_WIDTH,
  flexShrink: 0,
  textAlign: 'end',
  color: vars.color.textMuted,
  fontSize: chatSize(0.72),
  fontVariantNumeric: 'tabular-nums',
});

export const compactText = style({
  display: 'block',
  minWidth: 0,
});

export const compactBlock = style({
  minWidth: 0,
  color: vars.color.textPrimary,
  fontSize: chatSize(0.95),
  lineHeight: '1.55',
});

globalStyle(
  `${compactText} ${codeBlock}, ${compactText} pre, ${compactText} blockquote, ${compactText} table, ${compactText} ul, ${compactText} ol`,
  { clear: 'inline-start' }
);
globalStyle(`${compactText} > div > :not(:first-child)`, { clear: 'inline-start' });

globalStyle(`${compactLine} ${emojiOnly}`, { fontSize: 'inherit', lineHeight: 'inherit' });

globalStyle(`${compactBlock} ${mediaBox}`, { maxWidth: '240px' });
globalStyle(`${compactBlock} ${stickerBox}`, { width: '112px' });
