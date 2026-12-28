import { style, styleVariants } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';

export const ring = style({
  display: 'block',
  flexShrink: 0,
  transform: 'rotate(-90deg)',
});

export const tones = styleVariants({
  accent: { color: vars.color.accent },
  inverse: { color: '#fff' },
});

export const track = style({ opacity: 0.3 });

export const fill = style({ transition: 'stroke-dashoffset 200ms linear' });

export const overlay = style({
  position: 'absolute',
  top: '50%',
  left: '50%',
  transform: 'translate(-50%, -50%)',
  display: 'flex',
  padding: '10px',
  borderRadius: '50%',
  backgroundColor: 'rgba(0, 0, 0, 0.5)',
  pointerEvents: 'none',
});
