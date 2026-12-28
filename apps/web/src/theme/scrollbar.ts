/** The strip a scrollbar takes up next to the content; 0 where the browser draws its own (global.css.ts) */
export const SCROLL_LANE_VAR = '--wz-scroll-lane';
export const SCROLL_OVERFLOW_VAR = '--wz-scroll-overflow';

const lane = `var(${SCROLL_LANE_VAR}, 0px)`;

/** Always keeps the strip free, so nothing moves once there's enough to scroll. WebKit ignores `scrollbar-gutter` here. */
const laneScroll = { overflowY: `var(${SCROLL_OVERFLOW_VAR}, auto)` } as const;

/** For a scroll area with its own side padding: the scrollbar sits inside it */
export const laneInset = (padding: string) => ({
  ...laneScroll,
  paddingInline: `max(${padding}, ${lane}) max(0px, calc(${padding} - ${lane}))`,
});

/** For a scroll area inside a parent with at least 8px of padding: the scrollbar sits in the parent's */
export const laneOutset = { ...laneScroll, marginInlineEnd: `calc(0px - ${lane})` };

/** For a page with centred content: keeps it in the middle */
export const laneCentred = { ...laneScroll, paddingInlineStart: lane };

/** For a list whose rows have a 4px margin, ending in `rowGapEnd`: both sides get as wide as the strip */
export const laneRows = { ...laneScroll, paddingInlineStart: `calc(${lane} / 2)` };
export const rowGapEnd = `max(0px, calc(4px - ${lane}))`;

const ROW_END_VAR = '--wz-scroll-row-end';

/** For full-width rows with 16px side padding, ending in `rowPadEnd` */
export const laneFullRows = { ...laneScroll, vars: { [ROW_END_VAR]: `calc(16px - ${lane})` } };
export const rowPadEnd = `var(${ROW_END_VAR}, 16px)`;

/** Keeps fixed content next to a `laneRows` list as wide as its rows */
export const besideLaneRows = {
  paddingInlineStart: `calc(${lane} / 2)`,
  paddingInlineEnd: lane,
};
