import { style } from '@vanilla-extract/css';

export const dot = style({
  display: 'inline-block',
  width: '0.5em',
  height: '0.5em',
  borderRadius: '50%',
  marginInlineEnd: '0.35em',
  verticalAlign: 'middle',
  flexShrink: 0,
});

export const icon = style({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '1.1em',
  height: '1.1em',
  fontSize: '0.95em',
  lineHeight: 1,
  verticalAlign: 'middle',
  flexShrink: 0,
});

export const iconImg = style({
  width: '100%',
  height: '100%',
  objectFit: 'contain',
});
