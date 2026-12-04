import { style, styleVariants } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';

const base = style({
  display: 'inline-flex',
  alignItems: 'center',
  borderRadius: vars.radius.full,
  background: '#593695',
  color: '#ffffff',
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.03em',
  userSelect: 'none',
});

export const sizes = styleVariants({
  sm: [base, { padding: '0 5px', fontSize: vars.font.size.xs, lineHeight: '14px' }],
  md: [base, { padding: '0 7px', fontSize: vars.font.size.xs, lineHeight: '18px' }],
});
