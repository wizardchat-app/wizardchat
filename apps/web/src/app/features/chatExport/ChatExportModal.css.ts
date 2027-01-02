import { style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';

export const body = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '16px',
});

export const note = style({
  margin: 0,
  fontSize: vars.font.size.sm,
  lineHeight: 1.5,
  color: vars.color.textMuted,
});

export const progress = style({
  display: 'flex',
  alignItems: 'center',
  gap: '12px',
  paddingBlock: '8px',
  fontVariantNumeric: 'tabular-nums',
});
