import { style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';
import { fast } from '@/theme/animations.css';
import { YOUTUBE_RED } from './WatchTogether.css';
import { menuItem } from '../CallControlBar.css';
import { inlineEndSide } from '@/theme/direction.css';

export const MINI_WIDTH = 356;
export const MINI_VIDEO_HEIGHT = 200;
const MINI_HEADER_HEIGHT = 30;
const CONTROL_BAR_SPACE = 76;
const CONTROLS_HEIGHT = 40;

export const root = style({
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  width: '100%',
  height: '100%',
  overflow: 'hidden',
  borderRadius: vars.radius.md,
  backgroundColor: '#0b0b0f',
  color: '#fff',
  isolation: 'isolate',
  containerType: 'size',
});

export const backdrop = style({
  position: 'absolute',
  inset: '-60px',
  zIndex: -1,
  backgroundSize: 'cover',
  backgroundPosition: 'center',
  filter: 'blur(56px) saturate(1.5) brightness(0.5)',
  transform: 'scale(1.15)',
  selectors: {
    '&::after': {
      content: '""',
      position: 'absolute',
      inset: 0,
      background: 'linear-gradient(180deg, rgba(0, 0, 0, 0.2), rgba(0, 0, 0, 0.5))',
    },
  },
});

export const header = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  height: '44px',
  paddingBlock: '0',
  paddingInline: '10px 8px',
  flexShrink: 0,
});

export const label = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  flexShrink: 0,
  padding: '0 10px',
  borderRadius: vars.radius.full,
  backgroundColor: 'rgba(255, 255, 255, 0.14)',
  fontSize: vars.font.size.xs,
  fontWeight: 700,
  lineHeight: '22px',
  whiteSpace: 'nowrap',
  userSelect: 'none',
});

export const labelIcon = style({ color: YOUTUBE_RED });

export const viewers = style({
  display: 'inline-flex',
  alignItems: 'center',
  flexShrink: 0,
  gap: '4px',
  padding: '0 8px',
  borderRadius: vars.radius.full,
  backgroundColor: 'rgba(255, 255, 255, 0.14)',
  color: '#fff',
  fontSize: vars.font.size.xs,
  fontWeight: 700,
  lineHeight: '22px',
  fontVariantNumeric: 'tabular-nums',
  userSelect: 'none',
});

export const headerTitle = style({
  flex: 1,
  minWidth: 0,
  fontSize: vars.font.size.sm,
  fontWeight: 600,
});

const iconButtonBase = {
  position: 'relative',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '30px',
  height: '30px',
  flexShrink: 0,
  border: 'none',
  borderRadius: '50%',
  backgroundColor: 'rgba(255, 255, 255, 0.1)',
  color: '#fff',
  cursor: 'pointer',
  transition: `background-color ${fast}, color ${fast}`,
  ':hover': { backgroundColor: 'rgba(255, 255, 255, 0.2)' },
} as const;

export const iconButton = style(iconButtonBase);

export const iconButtonActive = style([
  iconButtonBase,
  { backgroundColor: '#fff', color: '#111', ':hover': { backgroundColor: '#fff' } },
]);

export const badge = style({
  position: 'absolute',
  top: '-4px',
  insetInlineEnd: '-6px',
  minWidth: '16px',
  padding: '0 4px',
  borderRadius: vars.radius.full,
  backgroundColor: vars.color.accent,
  color: '#fff',
  fontSize: vars.font.size.xs,
  fontWeight: 700,
  lineHeight: '16px',
  textAlign: 'center',
  fontVariantNumeric: 'tabular-nums',
});

export const body = style({
  display: 'flex',
  flex: 1,
  minHeight: 0,
  gap: '10px',
  padding: '0 10px calc(10px + var(--members-toggle-space, 0px))',
  '@container': {
    '(max-width: 760px)': { flexDirection: 'column' },
  },
});

export const video = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flex: 1,
  minWidth: `${MINI_WIDTH}px`,
  minHeight: `${MINI_VIDEO_HEIGHT + CONTROLS_HEIGHT + 8}px`,
  containerType: 'size',
});

export const stack = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
  width: `max(${MINI_WIDTH}px, min(100cqw, calc((100cqh - ${CONTROLS_HEIGHT + 8}px) * 16 / 9)))`,
});

export const slot = style({
  width: '100%',
  aspectRatio: '16 / 9',
  borderRadius: vars.radius.md,
  backgroundColor: '#000',
  boxShadow: '0 16px 48px rgba(0, 0, 0, 0.45)',
});

export const queue = style({
  display: 'flex',
  width: '340px',
  flexShrink: 0,
  minHeight: 0,
  '@container': {
    '(max-width: 760px)': { width: '100%', flex: '0 1 45%', minHeight: '140px' },
  },
});

const MINI_INSET = '12px';

const miniBase = style({
  position: 'absolute',
  zIndex: 85,
  touchAction: 'none',
  display: 'flex',
  flexDirection: 'column',
  width: `${MINI_WIDTH}px`,
  overflow: 'hidden',
  borderRadius: vars.radius.md,
  backgroundColor: '#0b0b0f',
  boxShadow: '0 12px 36px rgba(0, 0, 0, 0.5)',
});

export const mini = {
  tl: style([miniBase, { top: MINI_INSET, insetInlineStart: MINI_INSET }]),
  tr: style([miniBase, { top: '56px', insetInlineEnd: MINI_INSET }]),
  bl: style([miniBase, { bottom: `${CONTROL_BAR_SPACE}px`, insetInlineStart: MINI_INSET }]),
  br: style([miniBase, { bottom: `${CONTROL_BAR_SPACE}px`, insetInlineEnd: MINI_INSET }]),
};

export const miniHeader = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  height: `${MINI_HEADER_HEIGHT}px`,
  padding: '0 10px',
  border: 'none',
  backgroundColor: '#17171d',
  color: '#fff',
  textAlign: 'start',
  cursor: 'grab',
  transition: `background-color ${fast}`,
  ':hover': { backgroundColor: '#22222a' },
  ':active': { cursor: 'grabbing' },
});

export const miniIcon = style({ flexShrink: 0, color: YOUTUBE_RED });

export const miniSlot = style({
  position: 'relative',
  width: `${MINI_WIDTH}px`,
  height: `${MINI_VIDEO_HEIGHT}px`,
  backgroundColor: '#000',
});

export const menuItemDanger = style([
  menuItem,
  { color: vars.color.danger, ':hover': { color: vars.color.danger } },
]);

export const controls = style({
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  height: `${CONTROLS_HEIGHT}px`,
  padding: '0 6px',
  borderRadius: vars.radius.full,
  backgroundColor: 'rgba(0, 0, 0, 0.32)',
  border: '1px solid rgba(255, 255, 255, 0.08)',
  backdropFilter: 'blur(12px)',
  color: '#fff',
});

const roundButton = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  border: 'none',
  borderRadius: '50%',
  background: 'transparent',
  color: '#fff',
  cursor: 'pointer',
  transition: `background-color ${fast}, transform ${fast}, opacity ${fast}`,
} as const;

export const controlButton = style({
  ...roundButton,
  width: '32px',
  height: '32px',
  selectors: {
    '&:hover:not(:disabled)': { backgroundColor: 'rgba(255, 255, 255, 0.14)' },
    '&:disabled': { opacity: 0.35, cursor: 'default' },
  },
});

export const playButton = style({
  ...roundButton,
  width: '32px',
  height: '32px',
  backgroundColor: '#fff',
  color: '#111',
  ':hover': { transform: 'scale(1.06)' },
  ':active': { transform: 'scale(0.95)' },
});

export const miniPlayButton = style({
  ...roundButton,
  width: '22px',
  height: '22px',
  color: '#fff',
  ':hover': { backgroundColor: 'rgba(255, 255, 255, 0.16)' },
});

const track = {
  height: '4px',
  borderRadius: vars.radius.xs,
  background: `linear-gradient(to ${inlineEndSide}, #fff var(--progress, 0%), rgba(255, 255, 255, 0.25) var(--progress, 0%))`,
} as const;

const thumb = {
  width: '12px',
  height: '12px',
  border: 'none',
  borderRadius: '50%',
  backgroundColor: '#fff',
  boxShadow: '0 1px 4px rgba(0, 0, 0, 0.4)',
  opacity: 0,
  transition: `opacity ${fast}`,
} as const;

const range = {
  display: 'block',
  height: '16px',
  margin: 0,
  appearance: 'none',
  background: 'transparent',
  cursor: 'pointer',
  ':disabled': { cursor: 'default' },
  ':focus-visible': { outline: 'none' },
  selectors: {
    '&::-webkit-slider-runnable-track': track,
    '&::-moz-range-track': track,
    '&::-webkit-slider-thumb': { ...thumb, appearance: 'none', marginTop: '-4px' },
    '&::-moz-range-thumb': thumb,
    '&:hover:not(:disabled)::-webkit-slider-thumb, &:focus-visible::-webkit-slider-thumb': {
      opacity: 1,
    },
    '&:hover:not(:disabled)::-moz-range-thumb, &:focus-visible::-moz-range-thumb': { opacity: 1 },
  },
} as const;

export const seek = style({ ...range, flex: 1, minWidth: '60px', marginInlineStart: '6px' });

export const time = style({
  flexShrink: 0,
  padding: '0 4px',
  fontSize: vars.font.size.sm,
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
});

export const timeTotal = style({ color: 'rgba(255, 255, 255, 0.6)' });

export const waiting = style({
  flexShrink: 1,
  minWidth: 0,
  fontSize: vars.font.size.sm,
  color: 'rgba(255, 255, 255, 0.75)',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
});

export const volume = style({
  display: 'inline-flex',
  alignItems: 'center',
  flexShrink: 0,
});

export const volumePopover = style({
  selectors: {
    '&[data-popover]': {
      minWidth: 0,
      width: '40px',
      padding: 0,
      overflow: 'visible',
      scrollbarGutter: 'auto',
      border: '1px solid rgba(255, 255, 255, 0.08)',
      backgroundColor: 'rgba(0, 0, 0, 0.32)',
      boxShadow: 'none',
      backdropFilter: 'blur(12px)',
      borderRadius: vars.radius.full,
    },
  },
});

export const volumePanel = style({
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  height: '120px',
  color: '#fff',
});

export const volumeSlider = style({
  ...range,
  position: 'absolute',
  top: '50%',
  left: '50%',
  width: '92px',
  transform: 'translate(-50%, -50%) rotate(-90deg)',
  selectors: {
    ...range.selectors,
    '&::-webkit-slider-thumb': { ...thumb, appearance: 'none', marginTop: '-4px', opacity: 1 },
    '&::-moz-range-thumb': { ...thumb, opacity: 1 },
  },
});
