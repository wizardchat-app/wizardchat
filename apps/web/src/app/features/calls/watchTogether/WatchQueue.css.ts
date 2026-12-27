import { style } from '@vanilla-extract/css';
import { laneInset } from '@/theme/scrollbar';
import { vars } from '@/theme/vars.css';

const TEXT = '#fff';
const MUTED = 'rgba(255, 255, 255, 0.6)';
const HOVER = 'rgba(255, 255, 255, 0.08)';

export const panel = style({
  display: 'flex',
  flexDirection: 'column',
  width: '100%',
  height: '100%',
  minHeight: 0,
  borderRadius: vars.radius.md,
  backgroundColor: 'rgba(0, 0, 0, 0.32)',
  border: '1px solid rgba(255, 255, 255, 0.08)',
  backdropFilter: 'blur(12px)',
  color: TEXT,
  overflow: 'hidden',
});

export const header = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
  paddingBlock: '10px 6px',
  paddingInline: '16px 10px',
});

export const heading = style({
  display: 'inline-flex',
  alignItems: 'baseline',
  gap: '8px',
  fontSize: vars.font.size.md,
  fontWeight: 700,
  color: TEXT,
});

export const count = style({
  fontSize: vars.font.size.sm,
  fontWeight: 600,
  color: MUTED,
  fontVariantNumeric: 'tabular-nums',
});

export const headerActions = style({
  display: 'inline-flex',
  gap: '2px',
});

export const action = style({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '28px',
  height: '28px',
  flexShrink: 0,
  border: 'none',
  borderRadius: vars.radius.sm,
  background: 'none',
  color: MUTED,
  cursor: 'pointer',
  ':hover': { backgroundColor: HOVER, color: TEXT },
});

export const actionDanger = style([action, { ':hover': { color: vars.color.danger } }]);

export const actionDestructive = style([
  action,
  { color: vars.color.danger, ':hover': { color: vars.color.danger } },
]);

export const sectionRow = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  paddingInlineEnd: '4px',
});

export const addRow = style({
  display: 'flex',
  gap: '6px',
  padding: '4px 12px 8px',
});

export const addInput = style({
  flex: 1,
  minWidth: 0,
  height: '34px',
  padding: '0 10px',
  border: '1px solid rgba(255, 255, 255, 0.12)',
  borderRadius: vars.radius.sm,
  backgroundColor: 'rgba(255, 255, 255, 0.08)',
  color: TEXT,
  fontSize: vars.font.size.sm,
  outline: 'none',
  ':focus': { borderColor: vars.color.accent },
  '::placeholder': { color: MUTED },
});

export const addButton = style({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minWidth: '56px',
  height: '34px',
  padding: '0 12px',
  border: 'none',
  borderRadius: vars.radius.sm,
  backgroundColor: vars.color.accent,
  color: '#fff',
  fontSize: vars.font.size.sm,
  fontWeight: 600,
  cursor: 'pointer',
  ':hover': { backgroundColor: vars.color.accentHover },
  ':disabled': { opacity: 0.5, cursor: 'default' },
});

export const notice = style({
  padding: '0 16px 8px',
  fontSize: vars.font.size.sm,
  color: MUTED,
});

export const noticeError = style([notice, { color: vars.color.error }]);

export const body = style({
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  paddingBlock: '0 10px',
  ...laneInset('8px'),
});

export const sectionLabel = style({
  padding: '10px 8px 4px',
  fontSize: vars.font.size.xs,
  fontWeight: 700,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  color: MUTED,
});

export const list = style({
  listStyle: 'none',
  margin: 0,
  padding: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: '2px',
});

export const row = style({
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  paddingBlock: '6px',
  paddingInline: '2px 6px',
  borderRadius: vars.radius.sm,
  ':hover': { backgroundColor: HOVER },
});

export const rowDragging = style([
  row,
  {
    zIndex: 1,
    backgroundColor: 'rgba(40, 40, 48, 0.95)',
    boxShadow: '0 4px 14px rgba(0,0,0,0.3)',
  },
]);

export const rowCurrent = style([
  row,
  { paddingInlineStart: '8px', backgroundColor: 'rgba(255, 255, 255, 0.08)', ':hover': {} },
]);

export const rowPlayed = style([row, { paddingInlineStart: '8px', opacity: 0.75 }]);

export const handle = style({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '18px',
  height: '32px',
  flexShrink: 0,
  color: MUTED,
  cursor: 'grab',
  touchAction: 'none',
});

export const thumb = style({
  width: '64px',
  height: '36px',
  flexShrink: 0,
  objectFit: 'cover',
  borderRadius: vars.radius.sm,
  backgroundColor: '#000',
});

export const text = style({
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  flex: 1,
});

export const title = style({
  fontSize: vars.font.size.sm,
  fontWeight: 600,
  color: TEXT,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
});

export const titleCurrent = style([title, { color: TEXT }]);

export const metaRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  minWidth: 0,
});

export const meta = style({
  fontSize: vars.font.size.xs,
  color: MUTED,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
});

export const actions = style({
  display: 'none',
  flexShrink: 0,
  selectors: {
    [`${row}:hover &, ${row}:focus-within &`]: { display: 'inline-flex' },
  },
});

export const empty = style({
  padding: '6px 8px',
  fontSize: vars.font.size.sm,
  color: MUTED,
});

export const historyToggle = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  margin: '10px 0 4px',
  padding: '4px 8px',
  border: 'none',
  borderRadius: vars.radius.sm,
  background: 'none',
  color: MUTED,
  fontSize: vars.font.size.xs,
  fontWeight: 700,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  cursor: 'pointer',
  ':hover': { color: TEXT },
});
