import { style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';

export const errorText = style({
  color: vars.color.error,
  fontSize: vars.font.size.sm,
  marginTop: '8px',
});
