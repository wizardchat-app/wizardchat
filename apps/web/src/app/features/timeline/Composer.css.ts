import { keyframes, style, globalStyle } from '@vanilla-extract/css';
import { backdrop } from '@/theme/backdrop';
import { vars } from '@/theme/vars.css';
import { fast, med } from '@/theme/animations.css';
import { flipX } from '@/theme/direction';

export const composerWrap = style({
  ...backdrop('secondary'),
  padding: '0 8px 9px',
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
  flexShrink: 0,
  position: 'relative',
});

export const hiddenInput = style({
  display: 'none',
});

export const popoverLayerFixed = style({
  position: 'fixed',
  zIndex: 5000,
});

export const replyPreview = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  minWidth: 0,
  paddingBlock: '6px',
  paddingInline: '14px 8px',
  borderBottom: `1px solid ${vars.color.border}`,
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
});

export const replyIcon = style({
  flexShrink: 0,
});

export const replyText = style({
  flex: 1,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const replyName = style({
  color: vars.color.textPrimary,
  fontWeight: 600,
});

export const replySnippet = style({
  marginInlineStart: '6px',
});

export const statusStrip = style([replyPreview, { position: 'relative' }]);

export const uploadStrip = style([statusStrip, { paddingBottom: '12px' }]);

export const statusName = style({
  color: vars.color.textPrimary,
  fontWeight: 600,
});

export const statusMeta = style({
  marginInlineStart: '6px',
});

export const uploadProgressTrack = style({
  position: 'absolute',
  insetInlineStart: '14px',
  insetInlineEnd: '8px',
  bottom: '4px',
  height: '3px',
  borderRadius: vars.radius.xs,
  backgroundColor: vars.color.border,
  overflow: 'hidden',
});

export const uploadProgressFill = style({
  height: '100%',
  borderRadius: vars.radius.xs,
  backgroundColor: vars.color.accent,
  transition: `width ${med} ease`,
});

// Browsers don't report upload progress to the core, so until a real number arrives the bar just moves
const indeterminateSlide = keyframes({
  '0%': { transform: `translateX(${flipX('-100%')})` },
  '100%': { transform: `translateX(${flipX('250%')})` },
});

export const uploadProgressIndeterminate = style({
  width: '40%',
  height: '100%',
  borderRadius: vars.radius.xs,
  backgroundColor: vars.color.accent,
  animation: `${indeterminateSlide} 1.2s ease-in-out infinite`,
});

export const replyCancel = style({
  marginInlineStart: 'auto',
  background: 'none',
  border: 'none',
  color: vars.color.textMuted,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '2px 4px',
  borderRadius: vars.radius.sm,
  ':hover': { color: vars.color.textPrimary, backgroundColor: vars.color.bgHover },
});

const TOOLBAR_GAP = 6;
const TOOLBAR_HEIGHT = 38;
const TOOLBAR_ABOVE = `calc(100% + ${TOOLBAR_HEIGHT + TOOLBAR_GAP}px)`;

export const inputArea = style({
  position: 'relative',
});

export const floatingToolbar = style({
  position: 'absolute',
  bottom: '100%',
  insetInlineStart: 0,
  marginBottom: `${TOOLBAR_GAP}px`,
  display: 'flex',
  alignItems: 'center',
  gap: '2px',
  padding: '4px 6px',
  backgroundColor: vars.color.bgPrimary,
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.md,
  boxShadow: '0 4px 16px rgba(0,0,0,0.35)',
  zIndex: 200,
  pointerEvents: 'auto',
});

export const fmtBtn = style({
  width: '28px',
  height: '28px',
  borderRadius: vars.radius.sm,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  border: 'none',
  background: 'none',
  color: vars.color.textMuted,
  fontSize: vars.font.size.sm,
  flexShrink: 0,
  ':hover': { backgroundColor: vars.color.bgHover, color: vars.color.textPrimary },
});

export const fmtBtnActive = style({
  width: '28px',
  height: '28px',
  borderRadius: vars.radius.sm,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  border: 'none',
  background: 'none',
  color: vars.color.accent,
  fontSize: vars.font.size.sm,
  flexShrink: 0,
  ':hover': { backgroundColor: vars.color.bgHover, color: vars.color.accent },
});

export const composerBox = style({
  position: 'relative',
  minWidth: 0,
  overflow: 'hidden',
  backgroundColor: vars.color.bgTertiary,
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.md,
  transition: `border-color ${fast}, box-shadow ${fast}`,
  selectors: {
    '&:focus-within': {
      borderColor: `color-mix(in srgb, ${vars.color.accent} 45%, ${vars.color.border})`,
    },
  },
});

const caretBlink = keyframes({
  '0%, 50%': { opacity: 1 },
  '50.01%, 100%': { opacity: 0 },
});

export const idleCaret = style({
  position: 'absolute',
  width: '1px',
  backgroundColor: vars.color.textPrimary,
  pointerEvents: 'none',
  animation: `${caretBlink} 1.06s infinite`,
  '@media': {
    '(prefers-reduced-motion: reduce)': { animation: 'none' },
  },
});

export const inputRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: '4px',
  minWidth: 0,
  minHeight: '48px',
  overflowX: 'hidden',
  padding: '0 14px',
});

export const composerBlocked = style({
  display: 'flex',
  alignItems: 'center',
  gap: '12px',
  minHeight: '50px',
  padding: '6px 14px',
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.md,
  color: vars.color.textMuted,
  cursor: 'not-allowed',
  userSelect: 'none',
});

export const attachBtn = style({
  width: '28px',
  height: '28px',
  borderRadius: vars.radius.sm,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  border: 'none',
  background: 'none',
  color: vars.color.textMuted,
  fontSize: vars.font.size.md,
  flexShrink: 0,
  transition: `background-color ${fast}, color ${fast}`,
  ':hover': { backgroundColor: vars.color.bgHover, color: vars.color.textPrimary },
});

export const textarea = style({
  flex: 1,
  resize: 'none',
  minHeight: '32px',
  maxHeight: '180px',
  padding: '6px 8px',
  backgroundColor: 'transparent',
  color: vars.color.textPrimary,
  border: 'none',
  outline: 'none',
  fontSize: vars.font.size.md,
  lineHeight: '1.5',
  fontFamily: 'inherit',
  overflowY: 'hidden',
  '::placeholder': { color: vars.color.textMuted },
});

// Slate contentEditable editor replacing the textarea in the composer.
export const richEditor = style({
  flex: 1,
  minWidth: 0,
  minHeight: '32px',
  maxHeight: '180px',
  padding: '6px 8px',
  backgroundColor: 'transparent',
  color: vars.color.textPrimary,
  border: 'none',
  outline: 'none',
  fontSize: vars.font.size.md,
  lineHeight: '1.5',
  fontFamily: 'inherit',
  overflowY: 'auto',
  overflowX: 'hidden',
  wordBreak: 'break-word',
});

globalStyle(`${richEditor} p`, { margin: 0 });
globalStyle(`${richEditor} p + p`, { marginTop: '2px' });
globalStyle(`${richEditor} blockquote`, {
  margin: '2px 0',
  paddingInlineStart: '10px',
  borderInlineStart: `3px solid ${vars.color.accent}`,
  color: vars.color.textMuted,
});
globalStyle(`${richEditor} pre`, {
  margin: '2px 0',
  padding: '4px 8px',
  backgroundColor: vars.color.bgTertiary,
  borderRadius: vars.radius.sm,
  fontFamily: 'monospace',
  fontSize: '0.9em',
  overflowX: 'auto',
});
globalStyle(`${richEditor} code`, {
  backgroundColor: vars.color.bgTertiary,
  borderRadius: vars.radius.xs,
  padding: '1px 4px',
  fontFamily: 'monospace',
  fontSize: '0.9em',
});
globalStyle(`${richEditor} a`, {
  color: vars.color.link,
  cursor: 'pointer',
});
globalStyle(`${richEditor} [data-slate-placeholder]`, {
  color: `${vars.color.textMuted} !important`,
  pointerEvents: 'none',
  userSelect: 'none',
  opacity: '1 !important',
  top: '6px !important',
  insetInlineStart: '8px !important',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  maxWidth: '100%',
});
globalStyle(`${richEditor} .mention-pill`, {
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

globalStyle(`${richEditor} .mention-pill.mention-pill-self`, {
  backgroundColor: `color-mix(in srgb, ${vars.color.danger} 18%, transparent)`,
  color: vars.color.danger,
});

globalStyle(`${richEditor} .mention-pill.room-mention-pill`, {
  backgroundColor: `color-mix(in srgb, ${vars.color.danger} 22%, transparent)`,
  color: vars.color.danger,
});

globalStyle(`${richEditor} .mention-pill.mention-pill-selected`, {
  backgroundColor: vars.color.accent,
  color: vars.color.onAccent,
  borderRadius: 0,
  boxShadow: `0 -0.045em 0 0.06em ${vars.color.accent}`,
});

export const sendBtn = style({
  width: '28px',
  height: '28px',
  borderRadius: vars.radius.sm,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  backgroundColor: vars.color.accent,
  color: vars.color.onAccent,
  border: 'none',
  cursor: 'pointer',
  fontSize: vars.font.size.sm,
  flexShrink: 0,
  transition: `background-color ${fast}, transform ${fast}`,
  ':hover': { backgroundColor: vars.color.accentHover },
  ':disabled': { opacity: 0.4, cursor: 'not-allowed', transform: 'none' },
});

export const emojiBtn = style([attachBtn]);

export const emojiBtnActive = style([
  attachBtn,
  {
    color: vars.color.accent,
    ':hover': { backgroundColor: vars.color.bgHover, color: vars.color.accent },
  },
]);

export const moreBtn = style({
  width: '28px',
  height: '28px',
  borderRadius: vars.radius.sm,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  border: 'none',
  background: 'none',
  color: vars.color.textMuted,
  fontSize: vars.font.size.md,
  flexShrink: 0,
  transition: `background-color ${fast}, color ${fast}`,
  ':hover': { backgroundColor: vars.color.bgHover, color: vars.color.textPrimary },
});

export const moreBtnActive = style([
  moreBtn,
  {
    color: vars.color.accent,
    ':hover': { backgroundColor: vars.color.bgHover, color: vars.color.accent },
  },
]);

export const linkPopover = style({
  position: 'absolute',
  bottom: TOOLBAR_ABOVE,
  insetInlineStart: 0,
  zIndex: 5000,
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
  padding: '10px 12px',
  backgroundColor: vars.color.bgPrimary,
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.md,
  boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
});

export const linkLabel = style({
  fontSize: vars.font.size.xs,
  fontWeight: 600,
  color: vars.color.textMuted,
  textTransform: 'uppercase',
  letterSpacing: '0.02em',
});

export const linkInput = style({
  width: '240px',
  padding: '6px 8px',
  backgroundColor: vars.color.bgInput,
  color: vars.color.textPrimary,
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.sm,
  outline: 'none',
  fontSize: vars.font.size.md,
  fontFamily: 'inherit',
  transition: `border-color ${fast}, box-shadow ${fast}`,
  ':focus': {
    borderColor: vars.color.accent,
    boxShadow: `0 0 0 2px color-mix(in srgb, ${vars.color.accent} 18%, transparent)`,
  },
  '::placeholder': { color: vars.color.textMuted },
});

export const linkActions = style({
  display: 'flex',
  justifyContent: 'flex-end',
  gap: '6px',
});

const linkBtnBase = style({
  padding: '5px 14px',
  borderRadius: vars.radius.sm,
  border: 'none',
  cursor: 'pointer',
  fontSize: vars.font.size.sm,
  fontWeight: 600,
  transition: `background-color ${fast}, color ${fast}`,
});

export const linkApply = style([
  linkBtnBase,
  {
    backgroundColor: vars.color.accent,
    color: vars.color.onAccent,
    ':hover': { backgroundColor: vars.color.accentHover },
    ':disabled': { opacity: 0.4, cursor: 'not-allowed' },
  },
]);

export const linkCancel = style([
  linkBtnBase,
  {
    backgroundColor: 'transparent',
    color: vars.color.textMuted,
    ':hover': { backgroundColor: vars.color.bgHover, color: vars.color.textPrimary },
  },
]);

export const identityStrip = style([statusStrip, { alignItems: 'center', gap: '10px' }]);

export const identityIcon = style({
  flexShrink: 0,
  color: vars.color.warning,
});

export const identityText = style({
  flex: 1,
  minWidth: 0,
  color: vars.color.textPrimary,
  overflowWrap: 'anywhere',
});

export const personaStrip = style([
  statusStrip,
  {
    alignItems: 'center',
    gap: '8px',
    width: '100%',
    border: 'none',
    borderBottom: `1px solid ${vars.color.border}`,
    background: 'none',
    cursor: 'pointer',
    textAlign: 'start',
    color: vars.color.textMuted,
    fontFamily: 'inherit',
    lineHeight: 'inherit',
    ':hover': { color: vars.color.textPrimary },
  },
]);
