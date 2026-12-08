import { keyframes } from '@vanilla-extract/css';
import { flipX } from './direction';

export const fast = '100ms';
export const med = '200ms';
export const slow = '300ms';

export const pulse = keyframes({
  '0%': { opacity: 0.6 },
  '50%': { opacity: 1 },
  '100%': { opacity: 0.6 },
});

export const fadeIn = keyframes({
  from: { opacity: 0 },
  to: { opacity: 1 },
});

export const fadeInUp = keyframes({
  from: { opacity: 0, transform: 'translateY(8px)' },
  to: { opacity: 1, transform: 'translateY(0)' },
});

export const scaleIn = keyframes({
  from: { opacity: 0, transform: 'scale(0.95)' },
  to: { opacity: 1, transform: 'scale(1)' },
});

export const slideInRight = keyframes({
  from: { transform: `translateX(${flipX('100%')})` },
  to: { transform: 'translateX(0)' },
});
