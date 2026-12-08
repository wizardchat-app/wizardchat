import { createVar, globalStyle, style } from '@vanilla-extract/css';

export const inlineSign = createVar();
export const inlineStartSide = createVar();
export const inlineEndSide = createVar();

globalStyle(':root', {
  vars: { [inlineSign]: '1', [inlineStartSide]: 'left', [inlineEndSide]: 'right' },
});
globalStyle('[dir="rtl"]', {
  vars: { [inlineSign]: '-1', [inlineStartSide]: 'right', [inlineEndSide]: 'left' },
});

export const mirrorRtl = style({
  selectors: { '[dir="rtl"] &': { scale: '-1 1' } },
});
