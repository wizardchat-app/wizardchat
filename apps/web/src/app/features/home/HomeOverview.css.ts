import { style } from '@vanilla-extract/css';
import { laneCentred } from '@/theme/scrollbar';
import { vars } from '@/theme/vars.css';
import { fast } from '@/theme/animations.css';

const NARROW = '(max-width: 440px)';

export const page = style({
  position: 'relative',
  containerType: 'inline-size',
  flex: 1,
  minWidth: 0,
  height: '100%',
  ...laneCentred,
});

export const content = style({
  maxWidth: '980px',
  margin: '0 auto',
  padding: '28px 24px 40px',
  display: 'flex',
  flexDirection: 'column',
  gap: '28px',
});

/** Where the panel's close button was */
export const corner = style({ position: 'absolute', top: '8px', insetInlineEnd: '8px' });

export const contentBelowCorner = style([
  content,
  { '@container': { '(max-width: 1060px)': { paddingTop: '48px' } } },
]);

export const hero = style({
  display: 'flex',
  alignItems: 'center',
  gap: '18px',
  padding: '24px 28px',
  borderRadius: vars.radius.xl,
  border: `1px solid ${vars.color.border}`,
  backgroundColor: vars.color.bgSecondary,
  '@container': { [NARROW]: { flexWrap: 'wrap' } },
});

export const heroText = style({
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
  '@container': { [NARROW]: { flexBasis: '100%', order: 1 } },
});

export const heroTitle = style({
  margin: 0,
  // So scrollWidth is the text's own width, not the free space
  width: 'fit-content',
  maxWidth: '100%',
  fontSize: vars.font.size.xxl,
  fontWeight: 700,
  color: vars.color.textPrimary,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const heroActions = style({ display: 'flex', flexShrink: 0, gap: '8px' });

export const heroButton = style({
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  padding: '8px 14px',
  borderRadius: vars.radius.md,
  border: `1px solid ${vars.color.border}`,
  backgroundColor: vars.color.bgTertiary,
  color: vars.color.textPrimary,
  fontFamily: 'inherit',
  fontWeight: 600,
  fontSize: vars.font.size.md,
  cursor: 'pointer',
  transition: `background-color ${fast}`,
  ':hover': { backgroundColor: vars.color.bgHover },
});

export const heroIconButton = style([heroButton, { padding: '8px' }]);

export const dot = style({
  position: 'absolute',
  top: '-3px',
  insetInlineEnd: '-3px',
  width: '10px',
  height: '10px',
  borderRadius: '50%',
  backgroundColor: vars.color.accent,
  border: `2px solid ${vars.color.bgSecondary}`,
});

export const dotMention = style([dot, { backgroundColor: vars.color.danger }]);

export const section = style({ display: 'flex', flexDirection: 'column', gap: '12px' });

export const sectionTitle = style({
  margin: 0,
  fontSize: vars.font.size.lg,
  fontWeight: 600,
  color: vars.color.textPrimary,
});

export const actions = style({
  display: 'grid',
  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
  gap: '12px',
  '@container': { [NARROW]: { gridTemplateColumns: 'minmax(0, 1fr)' } },
});

export const action = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '10px',
  padding: '22px 12px',
  borderRadius: vars.radius.xl,
  border: `1px solid ${vars.color.border}`,
  backgroundColor: vars.color.bgSecondary,
  color: vars.color.textPrimary,
  fontFamily: 'inherit',
  fontWeight: 600,
  fontSize: vars.font.size.md,
  textAlign: 'center',
  cursor: 'pointer',
  transition: `background-color ${fast}, border-color ${fast}`,
  ':hover': {
    backgroundColor: vars.color.bgHover,
    borderColor: `rgba(${vars.color.accentRgb}, 0.5)`,
  },
});

export const actionIcon = style({ color: vars.color.accent });

export const appsCard = style({
  display: 'flex',
  alignItems: 'center',
  gap: '14px',
  '@container': { [NARROW]: { flexWrap: 'wrap' } },
  padding: '16px 20px',
  borderRadius: vars.radius.xl,
  border: `1px solid ${vars.color.border}`,
  backgroundColor: vars.color.bgSecondary,
});

export const appsIcon = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '44px',
  height: '44px',
  flexShrink: 0,
  borderRadius: '50%',
  color: vars.color.accent,
  backgroundColor: `rgba(${vars.color.accentRgb}, 0.14)`,
});

export const appsText = style({
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: '2px',
  '@container': { [NARROW]: { flexBasis: '140px' } },
});

export const appsTitle = style({ fontWeight: 600, color: vars.color.textPrimary });

export const appsSub = style({ fontSize: vars.font.size.sm, color: vars.color.textMuted });
