import { style } from '@vanilla-extract/css';
import { laneRows, rowGapEnd } from '@/theme/scrollbar';
import { vars } from '@/theme/vars.css';
import { pulse } from '@/theme/animations.css';

export const pickerWrap = style({
  position: 'fixed',
  width: '352px',
  height: '460px',
  backgroundColor: vars.color.bgSecondary,
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.md,
  overflow: 'hidden',
  boxShadow: '0 8px 32px rgba(0,0,0,0.45)',
  display: 'flex',
  flexDirection: 'column',
  zIndex: 10001,
});

export const searchWrap = style({
  display: 'flex',
  alignItems: 'center',
  gap: '4px',
  padding: '8px 8px 0',
  flexShrink: 0,
});

export const searchInner = style({
  position: 'relative',
  flex: 1,
  minWidth: 0,
});

export const searchInput = style({
  width: '100%',
  paddingBlock: '6px',
  paddingInline: '10px 28px',
  backgroundColor: vars.color.bgPrimary,
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.sm,
  color: vars.color.textPrimary,
  fontSize: vars.font.size.sm,
  outline: 'none',
  '::placeholder': {
    color: vars.color.textMuted,
  },
  ':focus': {
    borderColor: vars.color.accent,
  },
  boxSizing: 'border-box',
});

export const searchClearBtn = style({
  position: 'absolute',
  insetInlineEnd: '2px',
  top: '50%',
  transform: 'translateY(-50%)',
  width: '22px',
  height: '22px',
  borderRadius: vars.radius.sm,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  border: 'none',
  background: 'none',
  color: vars.color.textMuted,
  ':hover': {
    backgroundColor: vars.color.bgHover,
    color: vars.color.textPrimary,
  },
  ':focus-visible': {
    outline: `2px solid ${vars.color.accent}`,
    outlineOffset: 1,
  },
});

export const pickerWrapNaked = style({
  display: 'flex',
  flexDirection: 'column',
  flex: 1,
  minHeight: 0,
});

export const bodyMain = style({
  display: 'flex',
  flexDirection: 'column',
  flex: 1,
  minWidth: 0,
  minHeight: 0,
});

export const body = style({
  display: 'flex',
  flex: 1,
  overflow: 'hidden',
  height: '100%',
});

export const navSidebar = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: '2px',
  padding: '6px 4px',
  backgroundColor: vars.color.bgPrimary,
  borderInlineEnd: `1px solid ${vars.color.border}`,
  flexShrink: 0,
  overflowY: 'auto',
  scrollbarWidth: 'none',
  '::-webkit-scrollbar': { display: 'none' },
});

export const navBtn = style({
  width: '28px',
  height: '28px',
  borderRadius: vars.radius.sm,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  border: 'none',
  background: 'none',
  fontSize: vars.font.size.md,
  lineHeight: 1,
  padding: 0,
  position: 'relative',
  ':hover': {
    backgroundColor: vars.color.bgHover,
  },
  ':focus-visible': {
    outline: `2px solid ${vars.color.accent}`,
    outlineOffset: 1,
  },
});

export const navBtnActive = style({
  backgroundColor: vars.color.bgHover,
});

export const navPill = style({
  position: 'absolute',
  insetInlineStart: '-4px',
  top: '50%',
  transform: 'translateY(-50%)',
  width: '4px',
  height: '0',
  opacity: 0,
  borderStartStartRadius: '0',
  borderStartEndRadius: '2px',
  borderEndEndRadius: '2px',
  borderEndStartRadius: '0',
  backgroundColor: vars.color.accent,
  transition: 'height 0.12s ease, opacity 0.12s ease',
  selectors: {
    [`${navBtn}:hover &`]: {
      height: '8px',
      opacity: 1,
    },
    [`${navBtnActive} &`]: {
      height: '20px',
      opacity: 1,
    },
    [`${navBtnActive}:hover &`]: {
      height: '20px',
      opacity: 1,
    },
  },
});

export const contentCol = style({
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  flex: 1,
  minWidth: 0,
  minHeight: 0,
});

export const emojiBody = style({
  flex: 1,
  overflowY: 'auto',
  ...laneRows,
  paddingBottom: '4px',
});

export const section = style({
  marginBottom: '4px',
});

export const sectionHeader = style({
  fontSize: vars.font.size.sm,
  fontWeight: 600,
  color: vars.color.textMuted,
  padding: '4px 8px',
  position: 'sticky',
  top: 0,
  backgroundColor: vars.color.bgSecondary,
  zIndex: 1,
});

export const grid = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(8, minmax(0, 1fr))',
  gap: '2px',
  paddingInline: `4px ${rowGapEnd}`,
});

export const emojiItem = style({
  width: '100%',
  aspectRatio: '1',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  border: 'none',
  background: 'none',
  borderRadius: vars.radius.sm,
  fontSize: vars.font.size.xl,
  lineHeight: 1,
  padding: 0,
  position: 'relative',
  overflow: 'hidden',
  ':hover': {
    backgroundColor: vars.color.bgHover,
  },
  ':focus-visible': {
    outline: `2px solid ${vars.color.accent}`,
    outlineOffset: 1,
  },
});

export const emojiImg = style({
  width: '22px',
  height: '22px',
  objectFit: 'contain',
});

export const navImg = style({
  width: '18px',
  height: '18px',
  objectFit: 'contain',
  borderRadius: vars.radius.xs,
});

export const searchCloseBtn = style({
  width: '24px',
  height: '24px',
  borderRadius: vars.radius.sm,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  border: 'none',
  background: 'none',
  color: vars.color.textMuted,
  flexShrink: 0,
  ':hover': {
    backgroundColor: vars.color.bgHover,
    color: vars.color.textPrimary,
  },
  ':focus-visible': {
    outline: `2px solid ${vars.color.accent}`,
    outlineOffset: 1,
  },
});

export const skeletonLabel = style({
  width: '96px',
  height: '10px',
  margin: '3px 0',
  borderRadius: vars.radius.sm,
  backgroundColor: vars.color.bgTertiary,
  animation: `${pulse} 1.4s ease-in-out infinite`,
});

export const skeletonTile = style({
  aspectRatio: '1',
  margin: '4px',
  borderRadius: vars.radius.sm,
  backgroundColor: vars.color.bgTertiary,
  animation: `${pulse} 1.4s ease-in-out infinite`,
});
