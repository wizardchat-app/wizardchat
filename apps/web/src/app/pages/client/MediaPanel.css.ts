import { globalStyle, style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';
import { fileIcon } from '@/app/features/timeline/Timeline.css';

export const month = style({
  position: 'sticky',
  top: 0,
  zIndex: 1,
  padding: '8px 12px',
  backgroundColor: vars.color.bgSecondary,
  color: vars.color.textMuted,
  fontSize: vars.font.size.sm,
  fontWeight: 600,
});

export const grid = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))',
  gap: '4px',
  padding: '0 12px 8px',
});

export const tile = style({
  position: 'relative',
  width: '100%',
  aspectRatio: '1',
  padding: 0,
  border: 'none',
  borderRadius: vars.radius.sm,
  overflow: 'hidden',
  backgroundColor: vars.color.bgTertiary,
  color: vars.color.textMuted,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  ':focus-visible': {
    outline: `2px solid ${vars.color.accent}`,
    outlineOffset: '2px',
  },
});

export const list = style({
  display: 'flex',
  flexDirection: 'column',
  padding: '0 4px 8px',
});

export const row = style({
  display: 'flex',
  alignItems: 'center',
  gap: '2px',
  padding: '8px',
  borderRadius: vars.radius.md,
  ':hover': {
    backgroundColor: vars.color.bgHover,
  },
});

globalStyle(`${row} ${fileIcon}`, { marginInlineEnd: '8px' });
globalStyle(`${row} a, ${row} a:hover`, { textDecoration: 'none' });

export const more = style({
  flexShrink: 0,
  minHeight: '1px',
});
