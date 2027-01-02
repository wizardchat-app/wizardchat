export const THREAD_PANEL_WIDTH_MIN = 450;
export const THREAD_PANEL_WIDTH_MAX = 600;
export const THREAD_PANEL_WIDTH_DEFAULT = 450;

export const READING_INSET = 'max(0px, calc((100% - 860px) / 2))';
export const CARDS_INSET = 'max(16px, calc((100% - 1200px) / 2))';

export const ROOM_LIST_WIDTH_MIN = 200;
export const ROOM_LIST_WIDTH_MAX = 400;
export const ROOM_LIST_WIDTH_DEFAULT = 240;

export const MEMBERS_PANEL_WIDTH_MIN = 220;
export const MEMBERS_PANEL_WIDTH_MAX = 420;
export const MEMBERS_PANEL_WIDTH_DEFAULT = 260;

export const SPACES_LIST_WIDTH = 64;

/** Space next to the room list in a 1200px window; with less, side panels cover the chat */
export const SIDE_BY_SIDE_WIDTH_MIN = 1200 - SPACES_LIST_WIDTH - ROOM_LIST_WIDTH_DEFAULT;

export const TIMELINE_WIDTH_MIN = 320;
/** So the timeline and a side panel still fit side by side in the smallest desktop window (800px) */
export const NARROW_PANE_WIDTH_MIN = 268;

export const WIDGETS_PANEL_WIDTH_MIN = 450;
export const WIDGETS_PANEL_WIDTH_MAX = 960;
export const WIDGETS_PANEL_WIDTH_DEFAULT = 480;
