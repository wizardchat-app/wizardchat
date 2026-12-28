import { style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';

export const star = style({
  position: 'absolute',
  top: '4px',
  insetInlineEnd: '4px',
  width: '24px',
  height: '24px',
  borderRadius: vars.radius.sm,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  border: 'none',
  backgroundColor: 'rgba(0,0,0,0.5)',
  color: '#fff',
  backdropFilter: 'blur(2px)',
  opacity: 0,
  transition: 'opacity 120ms ease',
  selectors: {
    [`*:hover > &`]: { opacity: 1 },
    [`&[data-active="true"]`]: { opacity: 1, color: vars.color.accent },
    [`&[data-coarse="true"]`]: { opacity: 1 },
    [`&[aria-disabled="true"]`]: { cursor: 'default' },
    [`&[data-coarse="true"][aria-disabled="true"]`]: { opacity: 0.4 },
    [`*:hover > &[aria-disabled="true"]`]: { opacity: 0.4 },
  },
  ':hover': { backgroundColor: 'rgba(0,0,0,0.65)' },
  ':focus-visible': {
    outline: `2px solid ${vars.color.accent}`,
    outlineOffset: 1,
    opacity: 1,
  },
});
