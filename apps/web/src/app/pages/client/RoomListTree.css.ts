import { createVar, style } from '@vanilla-extract/css';
import { uiZoom } from '@/theme/uiDensity';
import { vars } from '@/theme/vars.css';

const step = createVar();
const line = createVar();

const px = (n: number) => `calc(${n}px * ${uiZoom})`;

export const container = style({ containerType: 'inline-size' });

// The deepest row gives up at most 30% of the panel, so names stay readable at any depth
const indentVars = {
  [step]: `min(${px(16)}, 30cqi / var(--tree-depth))`,
  [line]: `min(${px(6)}, ${step} / 2)`,
};

export const spaceRow = style({
  vars: indentVars,
  paddingInlineStart: `calc(var(--tree-level) * ${step})`,
});

// Room rows have 8px more space before their avatar than sub-space headers
export const roomRow = style({
  vars: indentVars,
  paddingInlineStart: `calc(var(--tree-level) * ${step} - ${px(8)})`,
});

export const guides = style({
  position: 'absolute',
  insetBlock: 0,
  insetInlineStart: px(4),
  display: 'flex',
  pointerEvents: 'none',
});

export const guide = style({
  width: step,
  display: 'flex',
  '::before': {
    content: '""',
    width: '1px',
    marginInlineStart: line,
    backgroundColor: vars.color.border,
  },
});
