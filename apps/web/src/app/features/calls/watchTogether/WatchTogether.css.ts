import { globalStyle, style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';

export const player = style({
  position: 'relative',
  width: '100%',
  height: '100%',
  borderRadius: vars.radius.md,
  overflow: 'hidden',
  backgroundColor: '#000',
});

export const playerCompact = style([player, { borderRadius: vars.radius.sm }]);

export const playerHost = style({
  position: 'absolute',
  inset: 0,
});

globalStyle(`${playerHost} iframe`, {
  display: 'block',
  width: '100%',
  height: '100%',
  border: 0,
});

export const playerError = style({
  position: 'absolute',
  inset: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '24px',
  textAlign: 'center',
  color: '#fff',
  fontSize: vars.font.size.md,
  backgroundColor: 'rgba(0, 0, 0, 0.75)',
});

export const playerTop = style({
  position: 'absolute',
  top: '8px',
  insetInlineStart: '8px',
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  maxWidth: 'calc(100% - 60px)',
});

export const viewersChip = style({
  display: 'inline-flex',
  alignItems: 'center',
  flexShrink: 0,
  gap: '4px',
  padding: '0 7px',
  borderRadius: vars.radius.full,
  background: 'rgba(0, 0, 0, 0.6)',
  color: '#ffffff',
  fontSize: vars.font.size.xs,
  fontWeight: 700,
  lineHeight: '20px',
  fontVariantNumeric: 'tabular-nums',
  userSelect: 'none',
  pointerEvents: 'auto',
});

export const dialogBody = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '10px',
});

export const dialogNote = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
  lineHeight: 1.45,
});

export const invite = style([
  player,
  {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '12px',
    padding: '24px',
    textAlign: 'center',
    color: '#fff',
    background: 'linear-gradient(160deg, #1b1b22, #0b0b0f)',
  },
]);

export const inviteCompact = style([invite, { gap: '8px', padding: '10px' }]);

export const YOUTUBE_RED = '#ff3d3d';

export const inviteIcon = style({ color: YOUTUBE_RED });

export const inviteHide = style({
  position: 'absolute',
  top: '8px',
  insetInlineEnd: '8px',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '26px',
  height: '26px',
  border: 'none',
  borderRadius: '50%',
  backgroundColor: 'rgba(255, 255, 255, 0.12)',
  color: '#fff',
  cursor: 'pointer',
  ':hover': { backgroundColor: 'rgba(255, 255, 255, 0.22)' },
});

export const inviteTitle = style({
  fontSize: vars.font.size.md,
  fontWeight: 600,
});

export const inviteBody = style({
  maxWidth: '360px',
  fontSize: vars.font.size.sm,
  lineHeight: 1.5,
  color: 'rgba(255, 255, 255, 0.72)',
});

export const inviteActions = style({
  display: 'flex',
  gap: '8px',
});

const inviteButton = {
  padding: '8px 16px',
  border: 'none',
  borderRadius: vars.radius.sm,
  fontSize: vars.font.size.sm,
  fontWeight: 600,
  cursor: 'pointer',
} as const;

export const invitePrimary = style({
  ...inviteButton,
  backgroundColor: vars.color.accent,
  color: '#fff',
  ':hover': { backgroundColor: vars.color.accentHover },
});

export const inviteSecondary = style({
  ...inviteButton,
  backgroundColor: 'rgba(255, 255, 255, 0.12)',
  color: '#fff',
  ':hover': { backgroundColor: 'rgba(255, 255, 255, 0.2)' },
});

export const inviteLink = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  fontSize: vars.font.size.sm,
  color: 'rgba(255, 255, 255, 0.72)',
  textDecoration: 'none',
  ':hover': { color: '#fff', textDecoration: 'underline' },
});

export const slot = style({
  position: 'relative',
  width: '100%',
  height: '100%',
  borderRadius: vars.radius.md,
  backgroundColor: '#000',
});

export const layer = style({
  position: 'absolute',
  zIndex: 1,
  overflow: 'hidden',
  borderRadius: vars.radius.md,
});

export const layerMini = style([
  layer,
  { zIndex: 86, borderRadius: `0 0 ${vars.radius.md} ${vars.radius.md}` },
]);
