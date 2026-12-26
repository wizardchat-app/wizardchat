import { createVar, fallbackVar, style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';

export const viewSwitch = style({
  display: 'flex',
  gap: '2px',
  padding: '2px',
  borderRadius: vars.radius.md,
  backgroundColor: vars.color.bgPrimary,
  border: `1px solid ${vars.color.border}`,
});

export const viewOption = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '32px',
  height: '26px',
  padding: 0,
  border: 'none',
  borderRadius: vars.radius.sm,
  backgroundColor: 'transparent',
  color: vars.color.textMuted,
  cursor: 'pointer',
  ':hover': { backgroundColor: vars.color.bgHover, color: vars.color.textPrimary },
});

export const viewOptionActive = style([
  viewOption,
  { backgroundColor: vars.color.bgTertiary, color: vars.color.textPrimary },
]);

const indent = createVar();

export const treeScroll = style({
  containerType: 'inline-size',
  overflowX: 'auto',
  overflowY: 'hidden',
});

export const tree = style({
  vars: { [indent]: '28px', '--insert-indent': `calc(var(--insert-level) * ${indent})` },
  minWidth: `calc(var(--tree-depth) * ${indent} + 280px)`,
  '@container': { '(max-width: 480px)': { vars: { [indent]: '20px' } } },
});

export const treeRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  minHeight: '44px',
  paddingInlineEnd: '10px',
  borderRadius: vars.radius.md,
  ':hover': { backgroundColor: vars.color.bgHover },
  ':focus-visible': { outline: `1px solid ${vars.color.accent}`, outlineOffset: '-1px' },
});

export const treeRowClickable = style([treeRow, { cursor: 'pointer', userSelect: 'none' }]);

const step = fallbackVar(indent, '28px');

export const entry = style({
  position: 'relative',
  marginInlineStart: `calc(var(--row-level) * ${step})`,
  paddingInlineStart: '4px',
});

export const guides = style({
  position: 'absolute',
  insetBlock: 0,
  insetInlineEnd: '100%',
  display: 'flex',
  pointerEvents: 'none',
});

export const guide = style({
  width: step,
  display: 'flex',
  '::before': {
    content: '""',
    width: '1px',
    marginInlineStart: '18px',
    backgroundColor: vars.color.border,
  },
});

export const statusText = style({
  flex: 1,
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
});
