import { createVar, style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';
import { fadeIn, fast, med } from '@/theme/animations.css';

const mediaMaxHeight = createVar();

export const overlay = style({
  vars: { [mediaMaxHeight]: '90vh' },
  position: 'fixed',
  inset: 0,
  backgroundColor: 'rgba(0,0,0,0.85)',
  zIndex: 8000,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  overflow: 'hidden',
  touchAction: 'none',
  animation: `${fadeIn} ${fast} ease`,
});

export const overlayWithStrip = style({
  vars: { [mediaMaxHeight]: 'calc(100vh - 168px)' },
  paddingTop: '16px',
  paddingBottom: '136px',
});

export const mediaWrap = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  maxWidth: '90vw',
  maxHeight: mediaMaxHeight,
  position: 'relative',
});

export const spoilerSlide = style({
  position: 'relative',
  width: 'min(80vw, 560px)',
  height: 'min(70vh, 420px)',
  borderRadius: vars.radius.sm,
  overflow: 'hidden',
  backgroundColor: 'rgba(0,0,0,0.35)',
});

export const image = style({
  maxWidth: '90vw',
  maxHeight: mediaMaxHeight,
  objectFit: 'contain',
  borderRadius: vars.radius.sm,
  userSelect: 'none',
  transformOrigin: '0 0',
  touchAction: 'none',
});

export const imagePannable = style({
  cursor: 'grab',
  ':active': {
    cursor: 'grabbing',
  },
});

export const video = style({
  maxWidth: '90vw',
  maxHeight: mediaMaxHeight,
  borderRadius: vars.radius.sm,
  backgroundColor: '#000',
  outline: 'none',
});

export const closeBtn = style({
  position: 'fixed',
  top: '16px',
  insetInlineEnd: '16px',
  width: '40px',
  height: '40px',
  borderRadius: '50%',
  border: 'none',
  backgroundColor: 'rgba(0,0,0,0.5)',
  color: '#fff',
  fontSize: vars.font.size.xxl,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 8001,
  ':hover': {
    backgroundColor: 'rgba(0,0,0,0.7)',
  },
});

export const fullResLoading = style({
  position: 'absolute',
  top: '50%',
  left: '50%',
  transform: 'translate(-50%, -50%)',
  width: '36px',
  height: '36px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: '50%',
  backgroundColor: 'rgba(0,0,0,0.5)',
  pointerEvents: 'none',
  animation: `${fadeIn} ${med} ease 250ms both`,
});

export const fullResSpinner = style({
  selectors: {
    [`${fullResLoading} &`]: {
      borderColor: 'rgba(255,255,255,0.25)',
      borderTopColor: '#fff',
    },
  },
});

export const toolbar = style({
  position: 'fixed',
  bottom: '24px',
  left: '50%',
  transform: 'translateX(-50%)',
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '8px',
  width: 'max-content',
  maxWidth: 'calc(100vw - 32px)',
  backgroundColor: 'rgba(0,0,0,0.6)',
  padding: '6px 12px',
  borderRadius: vars.radius.md,
  zIndex: 8001,
  color: '#fff',
  fontSize: vars.font.size.md,
  userSelect: 'none',
});

export const toolbarMeta = style({
  display: 'flex',
  flexDirection: 'column',
  lineHeight: 1.3,
  marginInlineEnd: '4px',
});

export const senderName = style({
  fontWeight: 600,
  fontSize: vars.font.size.sm,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  maxWidth: '160px',
});

export const imageName = style({
  fontSize: vars.font.size.xs,
  opacity: 0.7,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  maxWidth: '160px',
});

export const zoomBtn = style({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '28px',
  height: '28px',
  border: 'none',
  borderRadius: vars.radius.md,
  background: 'rgba(255,255,255,0.15)',
  color: '#fff',
  cursor: 'pointer',
  fontSize: vars.font.size.md,
  fontWeight: 600,
  lineHeight: 1,
  ':hover': {
    background: 'rgba(255,255,255,0.25)',
  },
  ':disabled': {
    opacity: 0.35,
    cursor: 'default',
  },
});

export const zoomLabel = style({
  fontSize: vars.font.size.sm,
  fontWeight: 600,
  opacity: 0.85,
  minWidth: '44px',
  textAlign: 'center',
  border: 'none',
  background: 'transparent',
  color: '#fff',
  cursor: 'pointer',
  padding: '2px 4px',
  borderRadius: vars.radius.sm,
  ':hover': {
    background: 'rgba(255,255,255,0.15)',
  },
  ':disabled': {
    cursor: 'default',
    opacity: 0.85,
  },
});

export const downloadBtn = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  border: 'none',
  background: 'rgba(255,255,255,0.15)',
  color: '#fff',
  padding: '4px 10px',
  borderRadius: vars.radius.md,
  cursor: 'pointer',
  fontSize: vars.font.size.sm,
  fontWeight: 500,
  whiteSpace: 'nowrap',
  textDecoration: 'none',
  ':hover': {
    background: 'rgba(255,255,255,0.25)',
    textDecoration: 'none',
  },
});

export const actionBtn = style([downloadBtn]);

export const toolbarAboveStrip = style({
  bottom: '84px',
});

export const metaLine = style({
  fontSize: vars.font.size.xs,
  opacity: 0.7,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  maxWidth: '240px',
});

export const counter = style({
  fontSize: vars.font.size.sm,
  opacity: 0.8,
  marginInlineEnd: '4px',
  minWidth: '40px',
  textAlign: 'center',
});

export const navBtn = style({
  position: 'fixed',
  top: '50%',
  transform: 'translateY(-50%)',
  width: '44px',
  height: '44px',
  borderRadius: '50%',
  border: 'none',
  backgroundColor: 'rgba(0,0,0,0.5)',
  color: '#fff',
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 8001,
  ':hover': {
    backgroundColor: 'rgba(0,0,0,0.7)',
  },
});

export const navPrev = style({
  insetInlineStart: '16px',
});

export const navNext = style({
  insetInlineEnd: '16px',
});

export const loading = style({
  minWidth: '120px',
  minHeight: '120px',
  borderRadius: vars.radius.sm,
  backgroundColor: 'rgba(255,255,255,0.15)',
  animation: `${fadeIn} 1.2s ease infinite alternate`,
});
