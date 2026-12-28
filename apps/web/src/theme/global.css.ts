import { globalStyle, keyframes } from '@vanilla-extract/css';
import { SCROLL_LANE_VAR, SCROLL_OVERFLOW_VAR } from './scrollbar';
import { vars } from './vars.css';
import { TOUCH_FIRST_QUERY } from './uiDensity';

const spin = keyframes({
  from: { transform: 'rotate(0deg)' },
  to: { transform: 'rotate(360deg)' },
});

globalStyle('.icon-spin', {
  animation: `${spin} 1s linear infinite`,
});

globalStyle('html', {
  fontSize: '16px',
  WebkitFontSmoothing: 'antialiased',
  MozOsxFontSmoothing: 'grayscale',
});

globalStyle('body', {
  fontFamily: vars.font.body,
  color: vars.color.textPrimary,
  backgroundColor: vars.color.bgPrimary,
  lineHeight: '1.5',
});

globalStyle('body', {
  '@media': {
    [TOUCH_FIRST_QUERY]: {
      WebkitTouchCallout: 'none',
      WebkitUserSelect: 'none',
      userSelect: 'none',
    },
  },
});

globalStyle('input, textarea, [contenteditable]:not([contenteditable="false"])', {
  '@media': {
    [TOUCH_FIRST_QUERY]: {
      WebkitTouchCallout: 'default',
      WebkitUserSelect: 'text',
      userSelect: 'text',
    },
  },
});

globalStyle('#root', {
  height: '100%',
  display: 'flex',
  flexDirection: 'column',
});

globalStyle('*', {
  scrollbarWidth: 'thin',
  scrollbarColor: `${vars.color.border} transparent`,
});

const HOVER = '(hover: hover)';
const OWN_SCROLLBAR = 'selector(::-webkit-scrollbar)';

globalStyle(':root', {
  '@media': {
    [HOVER]: {
      '@supports': {
        [OWN_SCROLLBAR]: {
          vars: { [SCROLL_LANE_VAR]: '8px', [SCROLL_OVERFLOW_VAR]: 'scroll' },
        },
      },
    },
  },
});

globalStyle('*', {
  '@media': {
    [HOVER]: {
      '@supports': {
        // The standard properties would turn the styled scrollbar off again
        [OWN_SCROLLBAR]: { scrollbarWidth: 'auto', scrollbarColor: 'auto' },
      },
    },
  },
});

globalStyle('*:not(:hover)', {
  '@media': {
    [HOVER]: {
      '@supports': {
        [`not ${OWN_SCROLLBAR}`]: { scrollbarColor: 'transparent transparent' },
      },
    },
  },
});

globalStyle('::-webkit-scrollbar', {
  width: '8px',
  height: '8px',
});

globalStyle('::-webkit-scrollbar-track, ::-webkit-scrollbar-corner', {
  background: 'transparent',
});

globalStyle('::-webkit-scrollbar-thumb', {
  backgroundColor: 'transparent',
  backgroundClip: 'content-box',
  border: '2px solid transparent',
  borderRadius: '4px',
});

globalStyle(':hover::-webkit-scrollbar-thumb', {
  backgroundColor: vars.color.border,
});

globalStyle('::-webkit-scrollbar-thumb:hover, ::-webkit-scrollbar-thumb:active', {
  backgroundColor: vars.color.textMuted,
});

globalStyle('::selection', {
  backgroundColor: vars.color.accent,
  color: vars.color.onAccent,
});

globalStyle(
  ':where(:focus-visible:not([tabindex="-1"], textarea, [contenteditable], input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"])))',
  {
    outline: `2px solid ${vars.color.accent}`,
    outlineOffset: '2px',
  }
);

globalStyle('a', {
  color: vars.color.link,
});

globalStyle('a:hover', {
  textDecoration: 'underline',
});

globalStyle('html.reduce-motion *, html.reduce-motion *::before, html.reduce-motion *::after', {
  animationDuration: '0.01ms !important',
  animationIterationCount: '1 !important',
  transitionDuration: '0.01ms !important',
  transitionDelay: '0ms !important',
});

globalStyle('html.reduce-motion .icon-spin', {
  animationDuration: '1s !important',
  animationIterationCount: 'infinite !important',
});

globalStyle('html.reduce-motion', {
  scrollBehavior: 'auto',
});

globalStyle('input:not([type]), input[type="text"], input[type="search"], textarea', {
  unicodeBidi: 'plaintext',
  textAlign: 'start',
});
