import { style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';
import { fast } from '@/theme/animations.css';

export const AVATAR_SIZE = 28;
export const AVATAR_GAP = 8;

export const row = style({
  display: 'flex',
  alignItems: 'center',
  gap: `${AVATAR_GAP}px`,
  margin: '0 14px',
  padding: '10px 0',
});

export const divider = style({
  borderTop: `1px solid ${vars.color.border}`,
});

export const user = style({
  display: 'inline-flex',
  flexShrink: 0,
  padding: 0,
  border: 'none',
  borderRadius: '50%',
  background: 'none',
  cursor: 'pointer',
  boxShadow: '0 0 0 2px transparent',
  transition: `box-shadow ${fast}`,
});

export const userSpeaking = style([user, { boxShadow: `0 0 0 2px ${vars.color.success}` }]);

export const more = style({
  fontSize: vars.font.size.sm,
  fontWeight: 600,
  color: vars.color.textMuted,
  whiteSpace: 'nowrap',
});
