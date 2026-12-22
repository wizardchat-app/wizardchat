import { style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';

export const popoverNaked = style({
  display: 'flex',
  flexDirection: 'column',
  flex: 1,
  minHeight: 0,
});

export const popover = style({
  width: '360px',
  height: '440px',
  backgroundColor: vars.color.bgSecondary,
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.md,
  overflow: 'hidden',
  boxShadow: '0 8px 32px rgba(0,0,0,0.45)',
  display: 'flex',
  flexDirection: 'column',
  zIndex: 5000,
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
  '::placeholder': { color: vars.color.textMuted },
  ':focus': { borderColor: vars.color.accent },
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
  ':hover': { backgroundColor: vars.color.bgHover, color: vars.color.textPrimary },
  ':focus-visible': {
    outline: `2px solid ${vars.color.accent}`,
    outlineOffset: 1,
  },
});

export const gridWrap = style({
  flex: 1,
  overflowY: 'auto',
  padding: '0 8px 8px',
});

export const attribution = style({
  padding: '6px 8px',
  color: vars.color.textMuted,
  fontSize: vars.font.size.xs,
  fontWeight: 600,
  textAlign: 'center',
});

export const masonry = style({
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  alignItems: 'start',
  gap: '6px',
  paddingTop: '6px',
});

export const masonryCol = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
  minWidth: 0,
});

export const gifItem = style({
  position: 'relative',
  width: '100%',
  overflow: 'hidden',
  borderRadius: vars.radius.sm,
  cursor: 'pointer',
  border: 'none',
  padding: 0,
  background: 'none',
  ':hover': { opacity: 0.85 },
  ':focus-visible': {
    outline: `2px solid ${vars.color.accent}`,
    outlineOffset: 1,
  },
});

export const gifImg = style({
  width: '100%',
  height: '100%',
  objectFit: 'cover',
  display: 'block',
});

export const favBtn = style({
  position: 'absolute',
  top: '4px',
  insetInlineEnd: '4px',
  width: '24px',
  height: '24px',
  borderRadius: vars.radius.sm,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  border: 'none',
  backgroundColor: 'rgba(0,0,0,0.5)',
  color: '#fff',
  backdropFilter: 'blur(2px)',
  opacity: 0,
  transition: 'opacity 120ms ease',
  selectors: {
    [`${gifItem}:hover &`]: { opacity: 1 },
    [`&[data-active="true"]`]: { opacity: 1, color: vars.color.accent },
    [`&[data-coarse="true"]`]: { opacity: 1 },
    [`&[aria-disabled="true"]`]: { cursor: 'default' },
    [`&[data-coarse="true"][aria-disabled="true"]`]: { opacity: 0.4 },
    [`${gifItem}:hover &[aria-disabled="true"]`]: { opacity: 0.4 },
  },
  ':hover': { backgroundColor: 'rgba(0,0,0,0.65)' },
  ':focus-visible': {
    outline: `2px solid ${vars.color.accent}`,
    outlineOffset: 1,
    opacity: 1,
  },
});

export const tabsSub = style({
  display: 'flex',
  gap: '2px',
  margin: '8px 8px 0',
  padding: '3px',
  borderRadius: vars.radius.md,
  backgroundColor: vars.color.bgTertiary,
  flexShrink: 0,
});

export const tabSub = style({
  flex: 1,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '6px',
  padding: '5px 8px',
  borderRadius: vars.radius.sm,
  fontSize: vars.font.size.sm,
  fontWeight: 500,
  cursor: 'pointer',
  border: 'none',
  background: 'none',
  color: vars.color.textMuted,
  ':hover': { color: vars.color.textPrimary },
  ':focus-visible': {
    outline: `2px solid ${vars.color.accent}`,
    outlineOffset: 1,
  },
});

export const tabSubActive = style({
  backgroundColor: vars.color.bgPrimary,
  color: vars.color.textPrimary,
  boxShadow: `0 0 0 1px ${vars.color.border}, 0 1px 2px rgba(0, 0, 0, 0.08)`,
});

export const tabCount = style({
  minWidth: '18px',
  padding: '0 6px',
  borderRadius: vars.radius.full,
  backgroundColor: vars.color.bgHover,
  color: vars.color.textMuted,
  fontSize: vars.font.size.xs,
  lineHeight: '16px',
  textAlign: 'center',
});

export const loadingState = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '40px 0',
  color: vars.color.textMuted,
});

export const consentWrap = style({
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  textAlign: 'center',
  gap: '12px',
  padding: '24px 20px',
});

export const consentTitle = style({
  fontSize: vars.font.size.md,
  fontWeight: 700,
  color: vars.color.textPrimary,
});

export const consentBody = style({
  fontSize: vars.font.size.md,
  lineHeight: 1.5,
  color: vars.color.textMuted,
  maxWidth: '300px',
});

export const consentBtn = style({
  padding: '8px 16px',
  borderRadius: vars.radius.sm,
  border: 'none',
  backgroundColor: vars.color.accent,
  color: vars.color.onAccent,
  fontSize: vars.font.size.sm,
  fontWeight: 600,
  cursor: 'pointer',
  ':hover': { opacity: 0.9 },
  ':focus-visible': {
    outline: `2px solid ${vars.color.accent}`,
    outlineOffset: 1,
  },
});
