import { style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';
import { fast } from '@/theme/animations.css';

export const userPanel = style({
  display: 'flex',
  alignItems: 'center',
  gap: '2px',
  height: '48px',
  paddingInline: '14px 8px',
});

export const userPanelIdentity = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  minWidth: 0,
  maxWidth: '100%',
  paddingBlock: '6px',
  paddingInline: '8px 4px',
  marginTop: '-6px',
  marginBottom: '-6px',
  marginInlineStart: '-8px',
  marginInlineEnd: 'auto',
  borderRadius: vars.radius.sm,
  cursor: 'pointer',
  transition: `background-color ${fast}`,
  ':hover': {
    backgroundColor: vars.color.bgHover,
  },
});

export const userPanelId = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const userPanelText = style({
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  lineHeight: 1.25,
});

export const userPanelStatus = style({
  fontSize: vars.font.size.xs,
  color: vars.color.textMuted,
  opacity: 0.85,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const voiceControls = style({
  display: 'flex',
  alignItems: 'center',
  gap: '2px',
  flexShrink: 0,
});

export const deafenStrike = style({
  position: 'relative',
  display: 'inline-flex',
});

export const deafenStrikeSlash = style({
  position: 'absolute',
  left: '50%',
  top: '50%',
  width: '22px',
  height: '2px',
  transform: 'translate(-50%, -50%) rotate(45deg)',
  pointerEvents: 'none',
});

export const deafenStrikeOutline = style({
  position: 'absolute',
  top: 0,
  insetInlineStart: '1px',
  insetInlineEnd: '1px',
  height: '1px',
  borderRadius: vars.radius.xs,
  background: vars.color.bgSecondary,
});

export const deafenStrikeCore = style({
  position: 'absolute',
  bottom: 0,
  insetInlineStart: '1px',
  insetInlineEnd: '1px',
  height: '1px',
  borderRadius: vars.radius.xs,
  background: 'currentColor',
});

export const avatarRing = style({
  display: 'inline-flex',
  flexShrink: 0,
  borderRadius: '50%',
  boxShadow: '0 0 0 2px transparent',
  transition: `box-shadow ${fast}`,
});

export const avatarRingSpeaking = style([
  avatarRing,
  { boxShadow: `0 0 0 2px ${vars.color.success}` },
]);
