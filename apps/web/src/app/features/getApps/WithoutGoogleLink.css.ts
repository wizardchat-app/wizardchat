import { style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';

export const text = style({
  color: vars.color.textMuted,
  fontSize: vars.font.size.sm,
  lineHeight: 1.4,
});

export const link = style({
  color: vars.color.link,
  textDecoration: 'none',
  whiteSpace: 'nowrap',
  selectors: {
    '&:hover': {
      textDecoration: 'underline',
    },
  },
});

export const icon = style({
  marginInlineStart: '3px',
  verticalAlign: '-2px',
});
