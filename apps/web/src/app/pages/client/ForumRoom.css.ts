import { style } from '@vanilla-extract/css';

export const forum = style({
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  overflow: 'hidden',
});

export const content = style({
  flex: 1,
  minHeight: 0,
  position: 'relative',
});

export const pane = style({
  position: 'absolute',
  inset: 0,
  display: 'flex',
});

export const paneHidden = style([pane, { visibility: 'hidden' }]);

export const panel = style({
  flex: 1,
  minWidth: 0,
  borderInlineStart: 'none',
});
