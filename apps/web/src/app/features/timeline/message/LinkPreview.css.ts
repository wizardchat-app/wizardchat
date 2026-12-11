import { style, globalStyle } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';
import { pulse } from '@/theme/animations.css';

export const card = style({
  display: 'flex',
  flexDirection: 'column',
  marginTop: '8px',
  borderRadius: vars.radius.md,
  border: `1px solid ${vars.color.border}`,
  backgroundColor: vars.color.bgSecondary,
  overflow: 'hidden',
  maxWidth: '360px',
  textDecoration: 'none',
  color: 'inherit',
  ':hover': {
    backgroundColor: vars.color.bgHover,
  },
});

export const image = style({
  width: '100%',
  maxHeight: '180px',
  objectFit: 'cover',
  display: 'block',
  backgroundColor: vars.color.bgTertiary,
});

export const imagePlaceholder = style([
  image,
  {
    aspectRatio: '1.91 / 1',
    animation: `${pulse} 1.5s ease-in-out infinite`,
  },
]);

export const body = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '3px',
  padding: '8px 10px',
  minWidth: 0,
});

export const title = style({
  fontSize: vars.font.size.sm,
  fontWeight: 600,
  color: vars.color.textPrimary,
  textDecoration: 'none',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  display: '-webkit-box',
  WebkitLineClamp: 2,
  WebkitBoxOrient: 'vertical',
  lineHeight: '1.35',
  ':hover': {
    textDecoration: 'none',
  },
});

export const description = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textSecondary,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  display: '-webkit-box',
  WebkitLineClamp: 2,
  WebkitBoxOrient: 'vertical',
  lineHeight: '1.4',
});

export const siteName = style({
  fontSize: vars.font.size.xs,
  color: vars.color.textMuted,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  marginTop: '2px',
});

globalStyle(`${card} a`, {
  textDecoration: 'none',
});
globalStyle(`${card} a:hover`, {
  textDecoration: 'none',
});

export const composerCard = style([
  card,
  {
    flexDirection: 'row',
    alignItems: 'center',
    margin: '8px 8px 0',
    maxWidth: 'none',
    ':hover': { backgroundColor: vars.color.bgSecondary },
  },
]);

export const composerImage = style({
  width: '64px',
  height: '64px',
  objectFit: 'cover',
  flexShrink: 0,
  backgroundColor: vars.color.bgTertiary,
});

export const composerBody = style([body, { flex: 1 }]);

export const remove = style({
  flexShrink: 0,
  marginInlineEnd: '6px',
});

export const media = style({
  position: 'relative',
  width: '100%',
  aspectRatio: '16 / 9',
  backgroundColor: '#000',
  overflow: 'hidden',
});

export const mediaImage = style({
  display: 'block',
  width: '100%',
  height: '100%',
  objectFit: 'cover',
});

export const play = style({
  position: 'absolute',
  inset: 0,
  margin: 'auto',
  width: '56px',
  height: '56px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  border: 0,
  borderRadius: vars.radius.full,
  backgroundColor: 'rgba(0, 0, 0, 0.6)',
  color: '#fff',
  cursor: 'pointer',
  ':hover': { backgroundColor: 'rgba(0, 0, 0, 0.75)' },
  ':focus-visible': { outline: `2px solid ${vars.color.accent}`, outlineOffset: '2px' },
});

export const embedPlayer = style({
  position: 'absolute',
  inset: 0,
});

globalStyle(`${embedPlayer} iframe`, {
  display: 'block',
  width: '100%',
  height: '100%',
  border: 0,
});

export const embedError = style({
  position: 'absolute',
  inset: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '16px',
  textAlign: 'center',
  fontSize: vars.font.size.sm,
  color: 'rgba(255, 255, 255, 0.8)',
});

export const consent = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '6px',
  padding: '10px',
  borderBottom: `1px solid ${vars.color.border}`,
});

export const consentBody = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textSecondary,
  lineHeight: '1.4',
});

export const consentActions = style({
  display: 'flex',
  justifyContent: 'flex-end',
  gap: '8px',
  marginTop: '4px',
});
