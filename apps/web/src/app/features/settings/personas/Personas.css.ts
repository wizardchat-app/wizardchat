import { style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';

export const triggerRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
});

export const triggerInput = style({
  flex: 1,
  minWidth: 0,
});

export const triggerKeep = style({
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
  whiteSpace: 'nowrap',
});

export const editorBody = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '16px',
});

export const editorHead = style({
  display: 'flex',
  alignItems: 'center',
  gap: '16px',
});

export const avatarButton = style({
  position: 'relative',
  display: 'flex',
  flexShrink: 0,
  padding: 0,
  border: 'none',
  borderRadius: '50%',
  background: 'none',
  cursor: 'pointer',
  selectors: {
    '&:disabled': { cursor: 'progress' },
    '&:focus-visible': { outline: `2px solid ${vars.color.accent}`, outlineOffset: '2px' },
  },
});

export const addTrigger = style({
  alignSelf: 'flex-start',
});

export const triggerList = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
});

export const triggerTags = style({
  display: 'flex',
  flexWrap: 'wrap',
  gap: '4px',
  marginTop: '2px',
});

export const triggerTag = style({
  maxWidth: '100%',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'pre',
  padding: '2px 6px',
  borderRadius: vars.radius.sm,
  backgroundColor: vars.color.bgTertiary,
  color: vars.color.textPrimary,
  fontFamily: 'monospace',
  fontSize: vars.font.size.sm,
});

export const triggerSample = style({
  color: vars.color.textMuted,
});
